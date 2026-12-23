/**
 * Whole-book OCR entry on the book page: one SVG button, a read-only plan
 * dialog, a Host-owned progress dialog and the resume/cancel actions.
 *
 * The Host owns the run. This component only shows the durable run snapshot,
 * so closing the dialog or leaving the book page never cancels anything; a
 * remount reads `book-status` and reconnects to a running (or interrupted)
 * run. The plan dialog is the one explicit confirmation: no OCR or prefix is
 * started until the reader presses the confirm button.
 * @module dsh-pdf-workbench/client/features/ocr/book
 */
import React from 'react'

import { errorText } from '../../shared/api.js'
import { KitButton, KitModal } from '../../shared/kit.js'
import { format } from '../../shared/locale.js'
import { h, useCallback, useEffect, useRef, useState } from '../../shared/react.js'
import { annotIcon } from '../reader/icons.js'
import { bookOcrCancel, bookOcrPlan, bookOcrStart, bookOcrStatus } from './client.js'

/** Stroke icon: scan frame with text lines. */
const OCR_BOOK_ICON = 'M4 8V5a1 1 0 0 1 1-1h3M16 4h3a1 1 0 0 1 1 1v3M20 16v3a1 1 0 0 1-1 1h-3M8 20H5a1 1 0 0 1-1-1v-3M7 12h10M9 9h6M9 15h6'

/** How often the open book page refreshes a running run. */
const RUN_POLL_MS = 1200

/** Chapter state → locale key. */
const CHAPTER_STATE_KEYS = {
  pending: 'bookOcrProgressStatePending',
  preparing: 'bookOcrProgressStatePreparing',
  ocr: 'bookOcrProgressStateOcr',
  prefix: 'bookOcrProgressStatePrefix',
  done: 'bookOcrProgressStateDone',
  skipped: 'bookOcrProgressStateSkipped',
  failed: 'bookOcrProgressStateFailed',
  cancelled: 'bookOcrProgressStateCancelled',
  excluded: 'bookOcrProgressStateExcluded',
}

/** Stable cost text: at most four decimals, no trailing zeroes. */
function formatCny(value) {
  const number = Number(value)
  if (!Number.isFinite(number) || number <= 0) return '0'
  return String(Number(number.toFixed(4)))
}

/** One chapter state label. */
function stateLabel(state) {
  const key = CHAPTER_STATE_KEYS[state]
  return key === undefined ? state : format(key)
}

/** A chapter's display title, falling back to its code. */
function bookOcrChapterTitle(chapter) {
  return typeof chapter.title === 'string' && chapter.title !== '' ? chapter.title : format('untitled', { code: chapter.code })
}

/** Total of one numeric field across a list. */
function sumOf(list, pick) {
  return (Array.isArray(list) ? list : []).reduce((total, item) => total + (Number(pick(item)) || 0), 0)
}

/**
 * The book page's whole-book OCR button and dialogs.
 * @param {{ book: object }} props - the catalog book row.
 * @returns {React.ReactElement} the button plus whichever dialog is open.
 */
export function BookOcrControl(props) {
  const book = props !== null && typeof props === 'object' && props.book !== null && typeof props.book === 'object'
    ? props.book
    : {}
  const bookId = typeof book.id === 'string' ? book.id : ''
  const [status, setStatus] = useState(null)
  const [view, setView] = useState('')
  const [plan, setPlan] = useState(null)
  const [selected, setSelected] = useState(() => new Set())
  const [prefix, setPrefix] = useState(false)
  const [planLoading, setPlanLoading] = useState(false)
  const [busy, setBusy] = useState(false)
  const [cancelling, setCancelling] = useState(false)
  const [error, setError] = useState('')
  // A cancel response (or a stale status poll started before it) must not flip
  // the dialog back to "running". Reset on the next start/continue.
  const ignoreRunning = useRef(false)
  const alive = useRef(true)

  useEffect(() => {
    alive.current = true
    return () => { alive.current = false }
  }, [])

  useEffect(() => {
    setStatus(null)
    setView('')
    setPlan(null)
    setSelected(new Set())
    setPrefix(false)
    setError('')
    ignoreRunning.current = false
    if (bookId === '') return undefined
    let pollCancelled = false
    bookOcrStatus(bookId).then(payload => {
      if (!pollCancelled && alive.current) setStatus(payload)
    }).catch(() => {})
    return () => { pollCancelled = true }
  }, [bookId])

  useEffect(() => {
    if (bookId === '' || status?.run?.state !== 'running') return undefined
    if (typeof window === 'undefined' || typeof window.setTimeout !== 'function') return undefined
    let pollCancelled = false
    let pollTimer = null
    const tick = () => {
      bookOcrStatus(bookId).then(payload => {
        if (pollCancelled || !alive.current) return
        if (ignoreRunning.current && payload?.run?.state === 'running') return
        setStatus(payload)
        if (payload?.run?.state === 'running') pollTimer = window.setTimeout(tick, RUN_POLL_MS)
      }).catch(() => {
        if (!pollCancelled && alive.current) pollTimer = window.setTimeout(tick, 3000)
      })
    }
    pollTimer = window.setTimeout(tick, 300)
    return () => {
      pollCancelled = true
      if (pollTimer !== null) window.clearTimeout(pollTimer)
    }
  }, [bookId, status?.run?.state])

  const run = status !== null && typeof status === 'object' && status.run !== null && typeof status.run === 'object'
    ? status.run
    : null
  const runState = run === null ? 'idle' : run.state
  const summary = run !== null && run.summary !== null && typeof run.summary === 'object' ? run.summary : null

  const setRunPayload = useCallback(payload => {
    const nextRun = payload !== null && typeof payload === 'object' && payload.run !== null && typeof payload.run === 'object'
      ? payload.run
      : run
    setStatus({ state: nextRun === null ? 'idle' : nextRun.state, active: nextRun !== null && nextRun.state === 'running', run: nextRun })
  }, [run])

  const openPlan = useCallback(async () => {
    if (bookId === '') return
    setView('plan')
    setPlan(null)
    setSelected(new Set())
    setPrefix(false)
    setError('')
    setPlanLoading(true)
    try {
      const payload = await bookOcrPlan(bookId)
      // The run may have started or failed in another tab between the button
      // press and this read; show the live progress instead of a stale plan.
        if (payload !== null && payload.run !== null && typeof payload.run === 'object'
          && ['running', 'failed'].includes(payload.run.state)) {
        setStatus({ state: payload.run.state, active: payload.run.state === 'running', run: payload.run })
        setView('progress')
        return
      }
      setPlan(payload)
      const initial = new Set((Array.isArray(payload.chapters) ? payload.chapters : [])
        .filter(chapter => chapter.ocr?.needs === true && Array.isArray(chapter.blockers) && chapter.blockers.length === 0)
        .map(chapter => chapter.code))
      setSelected(initial)
    } catch (reason) {
      setError(errorText(reason) || format('bookOcrUnknownError'))
    } finally {
      setPlanLoading(false)
    }
  }, [bookId])

  const closePlan = useCallback(() => {
    if (busy || planLoading) return
    setView('')
    setPlan(null)
    setError('')
  }, [busy, planLoading])

  const closeProgress = useCallback(() => {
    setView('')
    setError('')
  }, [])

  const handleButton = useCallback(() => {
    if (busy || planLoading) return
    if (run !== null && ['running', 'failed', 'done'].includes(run.state)) {
      setError('')
      setView('progress')
      return
    }
    void openPlan()
  }, [busy, planLoading, openPlan, run])

  const confirmStart = useCallback(async chapters => {
    if (busy || planLoading || bookId === '') return
    setBusy(true)
    setError('')
    try {
      ignoreRunning.current = false
      const payload = await bookOcrStart(bookId, {
        confirm: true,
        chapters,
        prefix,
      })
      setRunPayload(payload)
      setView('progress')
    } catch (reason) {
      setError(errorText(reason) || format('bookOcrUnknownError'))
    } finally {
      setBusy(false)
    }
  }, [bookId, busy, planLoading, prefix, setRunPayload])

  const continueRun = useCallback(async () => {
    if (busy || bookId === '') return
    setBusy(true)
    setError('')
    try {
      ignoreRunning.current = false
      const payload = await bookOcrStart(bookId, { confirm: true })
      setRunPayload(payload)
      setView('progress')
    } catch (reason) {
      setError(errorText(reason) || format('bookOcrUnknownError'))
    } finally {
      setBusy(false)
    }
  }, [bookId, busy, setRunPayload])

  const cancelRun = useCallback(async () => {
    if (busy || cancelling || bookId === '') return
    setCancelling(true)
    setError('')
    try {
      ignoreRunning.current = true
      const payload = await bookOcrCancel(bookId)
      setRunPayload(payload)
    } catch (reason) {
      setError(errorText(reason) || format('bookOcrUnknownError'))
    } finally {
      setCancelling(false)
    }
  }, [bookId, busy, cancelling, setRunPayload])

  const replan = useCallback(async () => {
    if (busy || bookId === '') return
    setBusy(true)
    setError('')
    try {
      // A failed run is "continue" until explicitly abandoned. Mark it
      // cancelled first so the new plan starts a fresh run instead of silently
      // resuming the old selection.
      if (run !== null && run.state === 'failed') {
        ignoreRunning.current = true
        const payload = await bookOcrCancel(bookId)
        setRunPayload(payload)
      }
      setView('')
      setPlan(null)
      setSelected(new Set())
      setPrefix(false)
      await openPlan()
    } catch (reason) {
      setError(errorText(reason) || format('bookOcrUnknownError'))
    } finally {
      setBusy(false)
    }
  }, [bookId, busy, openPlan, run, setRunPayload])

  /* -------------------------------------------------------------- button -- */
  const doneChapters = Number(summary?.done) || 0
  const totalChapters = Number(summary?.chapters) || 0
  const recognised = Number(summary?.recognizedPages) || 0
  const actualCny = formatCny(summary?.costCny)
  let hint = format('bookOcrButtonHint')
  let badge = ''
  let tone = ''
  if (runState === 'running') {
    hint = format('bookOcrButtonRunning', { done: doneChapters, total: totalChapters })
    badge = `${doneChapters}/${totalChapters}`
    tone = 'running'
  } else if (runState === 'failed') {
    hint = format('bookOcrButtonFailed', { message: run.error !== null && typeof run.error === 'object' && typeof run.error.message === 'string' ? run.error.message : format('bookOcrUnknownError') })
    badge = '!'
    tone = 'bad'
  } else if (runState === 'done') {
    hint = format('bookOcrButtonDone', { pages: recognised, cny: actualCny })
    badge = '✓'
    tone = 'ok'
  } else if (runState === 'cancelled') {
    hint = format('bookOcrButtonCancelled')
  }
  const trigger = h('button', {
    type: 'button',
    className: 'md-book-ocr',
    'data-state': runState,
    title: hint,
    'aria-label': format('bookOcrButtonAria', { hint }),
    'aria-haspopup': 'dialog',
    'aria-busy': planLoading || busy ? 'true' : undefined,
    onClick: handleButton,
  },
    annotIcon(OCR_BOOK_ICON, 16),
    badge === '' ? null : h('span', { className: 'md-book-ocr-badge', 'data-tone': tone, 'aria-hidden': true }, badge))

  /* --------------------------------------------------------------- plan -- */
  const chapters = Array.isArray(plan?.chapters) ? plan.chapters : []
  const globalBlockers = Array.isArray(plan?.blockers) ? plan.blockers : []
  const selectableOf = chapter => Array.isArray(chapter?.blockers) && chapter.blockers.length === 0
    && (chapter.ocr?.needs === true || (prefix && chapter.native === 'low' && chapter.prefix?.needed === true))
  const selectableChapters = chapters.filter(selectableOf)
  const chosenChapters = chapters.filter(chapter => selected.has(chapter.code) && selectableOf(chapter))
  const chosenPages = sumOf(chosenChapters.filter(chapter => chapter.ocr?.needs === true), chapter => chapter.ocr.plannedPages)
  const chosenCny = formatCny(sumOf(chosenChapters.filter(chapter => chapter.ocr?.needs === true), chapter => chapter.ocr.estimatedCny))
  const prefixOnly = chosenChapters.length > 0 && chosenChapters.every(chapter => chapter.ocr?.needs !== true)
  const canConfirm = chosenChapters.length > 0 && globalBlockers.length === 0 && !busy && !planLoading
  const selectedCount = chosenChapters.length

  const toggleChapter = code => {
    setSelected(previous => {
      const next = new Set(previous)
      if (next.has(code)) next.delete(code)
      else next.add(code)
      return next
    })
  }
  const togglePrefix = checked => {
    setPrefix(checked)
    setSelected(previous => {
      const next = new Set(previous)
      for (const chapter of chapters) {
        if (!checked && chapter.ocr?.needs !== true) next.delete(chapter.code)
        if (checked && Array.isArray(chapter.blockers) && chapter.blockers.length === 0
          && chapter.native === 'low' && chapter.prefix?.needed === true) next.add(chapter.code)
      }
      return next
    })
  }
  const chapterStatusText = chapter => {
    if (Array.isArray(chapter.blockers) && chapter.blockers.length > 0) {
      return format('bookOcrPlanChapterBlocked', { message: chapter.blockers[0].message })
    }
    if (chapter.ocr?.needs === true) {
      if (chapter.ocr.state === 'review') return format('bookOcrPlanChapterReview', { pages: chapter.ocr.plannedPages })
      if (chapter.ocr.state === 'partial') return format('bookOcrPlanChapterPartial', { pages: chapter.ocr.plannedPages })
      return format('bookOcrPlanChapterMissing', { pages: chapter.ocr.plannedPages })
    }
    if (prefix && chapter.native === 'low' && chapter.prefix?.needed === true) return format('bookOcrPlanPrefixOnly')
    if (chapter.native === 'ok') return format('bookOcrPlanChapterNative')
    if (chapter.ocr?.state === 'allowed') return format('bookOcrPlanChapterAllowed')
    if (chapter.ocr?.state === 'ready') return format('bookOcrPlanChapterReady')
    return ''
  }
  const planRow = chapter => {
    const selectable = selectableOf(chapter)
    const isChecked = selected.has(chapter.code) && selectable
    const statusText = chapterStatusText(chapter)
    const prefixNote = prefix && chapter.native === 'low'
      ? (chapter.prefix?.needed === true ? format('bookOcrPlanPrefixWill') : format('bookOcrPlanPrefixReady'))
      : ''
    const fee = chapter.ocr?.needs === true && chapter.ocr.estimatedCny > 0
      ? format('bookOcrPlanRowFee', { cny: formatCny(chapter.ocr.estimatedCny) })
      : ''
    const blocked = Array.isArray(chapter.blockers) && chapter.blockers.length > 0
    return h('li', {
      key: chapter.code,
      className: 'md-book-ocr-row',
      'data-disabled': selectable ? undefined : 'true',
      'data-blocked': blocked ? 'true' : undefined,
    },
      h('label', { className: 'md-book-ocr-row-main' },
        h('input', {
          type: 'checkbox',
          checked: isChecked,
          disabled: !selectable || busy,
          onChange: () => toggleChapter(chapter.code),
        }),
        h('span', { className: 'md-book-ocr-code' }, chapter.code),
        h('span', { className: 'md-book-ocr-title', title: bookOcrChapterTitle(chapter) }, bookOcrChapterTitle(chapter)),
        h('span', { className: 'md-book-ocr-pages' }, format('pages', { range: String(Number(chapter.pages) || 0) }))),
      h('div', { className: 'md-book-ocr-row-side' },
        statusText === '' ? null : h('span', { className: 'md-book-ocr-state', 'data-blocked': blocked ? 'true' : undefined }, statusText),
        fee === '' ? null : h('span', { className: 'md-book-ocr-fee' }, fee),
        prefixNote === '' ? null : h('span', { className: 'md-book-ocr-prefix-note' }, prefixNote)))
  }
  const planActions = h('div', { className: 'md-book-ocr-actions' },
    h(KitButton, {
      type: 'button',
      className: 'md-btn md-btn-small',
      disabled: busy || planLoading,
      onClick: closePlan,
    }, format('bookOcrPlanClose')),
    h(KitButton, {
      type: 'button',
      className: 'md-btn md-btn-primary',
      disabled: !canConfirm,
      title: canConfirm ? undefined : format('bookOcrPlanStartEmpty'),
      onClick: () => { void confirmStart(chosenChapters.map(chapter => chapter.code)) },
    }, prefixOnly
      ? format('bookOcrPlanStartPrefix')
      : canConfirm
        ? format('bookOcrPlanStart', { pages: chosenPages, cny: chosenCny })
        : format('bookOcrPlanStartEmpty')))
  const planBody = planLoading
    ? h('p', { className: 'md-book-ocr-loading', role: 'status', 'aria-live': 'polite' }, format('bookOcrPlanLoading'))
    : plan === null
      ? h('div', { className: 'md-book-ocr-dialog' },
        h('p', { className: 'md-book-ocr-error', role: 'alert' }, format('bookOcrPlanFailed', { message: error === '' ? format('bookOcrUnknownError') : error })),
        h('div', { className: 'md-book-ocr-actions' },
          h(KitButton, { type: 'button', className: 'md-btn md-btn-small', onClick: closePlan }, format('bookOcrPlanClose'))))
      : h('div', { className: 'md-book-ocr-dialog' },
        h('p', { className: 'md-book-ocr-intro' }, format('bookOcrPlanIntro')),
        h('div', { className: 'md-book-ocr-summary-line' },
          h('strong', null, format('bookOcrPlanSummary', { chapters: selectedCount, pages: chosenPages, cny: chosenCny })),
          h('span', { className: 'md-book-ocr-count' }, format('bookOcrPlanSelectedCount', { chapters: selectedCount, total: chapters.length }))),
        h('p', { className: 'md-book-ocr-note' }, format('bookOcrPlanPriceNote')),
        h('p', { className: 'md-book-ocr-note' }, format('bookOcrPlanBenefit')),
        h('p', { className: 'md-book-ocr-note' }, format('bookOcrPlanRules')),
        h('label', { className: 'md-book-ocr-prefix' },
          h('input', {
            type: 'checkbox',
            checked: prefix,
            disabled: busy,
            onChange: event => togglePrefix(event.target.checked === true),
          }),
          h('span', { className: 'md-book-ocr-prefix-title' }, format('bookOcrPlanPrefix')),
          h('span', { className: 'md-book-ocr-hint' }, format('bookOcrPlanPrefixHint'))),
        globalBlockers.length > 0
          ? h('p', { className: 'md-book-ocr-error', role: 'alert' }, format('bookOcrPlanBlocked', { message: globalBlockers.map(item => item.message).join('；') }))
          : null,
        h('div', { className: 'md-book-ocr-list-head' },
          h('span', null, format('bookOcrPlanSelectedCount', { chapters: selectedCount, total: chapters.length })),
          h('span', { className: 'md-book-ocr-list-actions' },
            h(KitButton, {
              type: 'button', className: 'md-btn md-btn-small md-btn-ghost',
              disabled: busy || selectableChapters.length === 0,
              onClick: () => setSelected(new Set(selectableChapters.map(chapter => chapter.code))),
            }, format('bookOcrPlanSelectAll')),
            h(KitButton, {
              type: 'button', className: 'md-btn md-btn-small md-btn-ghost',
              disabled: busy || selected.size === 0,
              onClick: () => setSelected(new Set()),
            }, format('bookOcrPlanClear')))),
        selectableChapters.length === 0
          ? h('p', { className: 'md-book-ocr-note' }, format('bookOcrPlanNoWork'))
          : null,
        h('ul', { className: 'md-book-ocr-list' }, chapters.map(planRow)),
        error === ''
          ? null
          : h('p', { className: 'md-book-ocr-error', role: 'alert' }, error),
        planActions)

  /* ----------------------------------------------------------- progress -- */
  const progressChapters = run === null ? [] : (Array.isArray(run.chapters) ? run.chapters.filter(chapter => chapter.selected === true) : [])
  const currentChapter = run !== null && run.current !== null
    ? progressChapters.find(chapter => chapter.code === run.current) ?? null
    : null
  const progressDone = Number(summary?.done) || 0
  const progressTotal = Number(summary?.chapters) || 0
  const percent = progressTotal > 0 ? Math.max(0, Math.min(100, Math.round(progressDone / progressTotal * 100))) : 0
  const progressTitle = runState === 'done'
    ? format('bookOcrProgressDoneTitle')
    : runState === 'failed'
      ? format('bookOcrProgressFailedTitle')
      : runState === 'cancelled'
        ? format('bookOcrProgressCancelledTitle')
        : format('bookOcrProgressTitle')
  const progressHint = runState === 'failed'
    ? format('bookOcrProgressFailedHint')
    : runState === 'cancelled'
      ? format('bookOcrProgressCancelledHint')
      : runState === 'done'
        ? format('bookOcrProgressDoneHint')
        : format('bookOcrProgressCloseHint')
  const progressActual = summary === null
    ? ''
    : format('bookOcrProgressActual', { pages: recognised, cny: actualCny })
  const progressPlanned = summary === null || runState === 'done'
    ? ''
    : format('bookOcrProgressPlanned', { pages: Number(summary.plannedPages) || 0, cny: formatCny(summary.estimatedCny) })
  const prefixTokens = Number(summary?.prefixTokens) || 0
  const progressActions = run === null
    ? h('div', { className: 'md-book-ocr-actions' },
      h(KitButton, { type: 'button', className: 'md-btn md-btn-small', onClick: closeProgress }, format('bookOcrProgressClose')))
    : h('div', { className: 'md-book-ocr-actions' },
      runState === 'running'
        ? h(KitButton, {
          type: 'button', className: 'md-btn md-btn-small md-btn-danger',
          disabled: cancelling || busy,
          onClick: () => { void cancelRun() },
        }, cancelling ? format('bookOcrProgressCancelling') : format('bookOcrProgressCancel'))
        : null,
      runState === 'failed'
        ? h(KitButton, {
          type: 'button', className: 'md-btn md-btn-small md-btn-primary',
          disabled: busy,
          onClick: () => { void continueRun() },
        }, format('bookOcrProgressContinue'))
        : null,
      runState === 'failed' || runState === 'done' || runState === 'cancelled'
        ? h(KitButton, {
          type: 'button',
          className: runState === 'failed' ? 'md-btn md-btn-small' : 'md-btn md-btn-small md-btn-primary',
          disabled: busy,
          onClick: () => { void replan() },
        }, format('bookOcrProgressReplan'))
        : null,
      h(KitButton, {
        type: 'button', className: 'md-btn md-btn-small',
        disabled: busy,
        onClick: closeProgress,
      }, format('bookOcrProgressClose')))
  const progressRow = chapter => {
    const rowTitle = bookOcrChapterTitle(chapter)
    const rowState = stateLabel(chapter.state)
    const errorTextValue = chapter.error !== null && typeof chapter.error === 'object' && typeof chapter.error.message === 'string'
      ? chapter.error.message
      : ''
    const prefixState = chapter.prefix !== null && typeof chapter.prefix === 'object' ? chapter.prefix.state : ''
    return h('li', {
      key: chapter.code,
      className: 'md-book-ocr-row md-book-ocr-progress-row',
      'data-current': run !== null && run.current === chapter.code ? 'true' : undefined,
      'data-state': chapter.state,
    },
      h('div', { className: 'md-book-ocr-row-main' },
        h('span', { className: 'md-book-ocr-code' }, chapter.code),
        h('span', { className: 'md-book-ocr-title', title: rowTitle }, rowTitle),
        h('span', { className: 'md-book-ocr-state', 'data-tone': chapter.state === 'failed' ? 'bad' : chapter.state === 'done' ? 'ok' : undefined }, rowState)),
      h('div', { className: 'md-book-ocr-row-side' },
        chapter.ocrTotal > 0 || chapter.ocrDone > 0
          ? h('span', { className: 'md-book-ocr-pages' }, `${Number(chapter.ocrDone) || 0}/${Number(chapter.ocrTotal) || 0}`)
          : null,
        Number(chapter.recognizedPages) > 0
          ? h('span', { className: 'md-book-ocr-fee' }, format('bookOcrProgressActual', { pages: Number(chapter.recognizedPages) || 0, cny: formatCny(chapter.costCny) }))
          : null,
        prefixState === 'ready'
          ? h('span', { className: 'md-book-ocr-prefix-note' }, format('bookOcrPlanPrefixReady'))
          : null,
        errorTextValue === '' ? null : h('span', { className: 'md-book-ocr-error' }, errorTextValue)))
  }
  const progressBody = run === null
    ? h('div', { className: 'md-book-ocr-dialog' },
      h('p', { className: 'md-book-ocr-note' }, error === '' ? format('bookOcrProgressEmpty') : error),
      progressActions)
    : h('div', { className: 'md-book-ocr-dialog' },
      h('p', { className: 'md-book-ocr-note' }, progressHint),
      h('div', { className: 'md-book-ocr-progress-head' },
        h('strong', null, format('bookOcrProgressSummary', { done: progressDone, total: progressTotal, pages: recognised, cny: actualCny })),
        h('span', { className: 'md-book-ocr-count' }, `${percent}%`)),
      h('div', { className: 'md-book-ocr-bar', role: 'progressbar', 'aria-valuemin': 0, 'aria-valuemax': 100, 'aria-valuenow': percent },
        h('span', { className: 'md-book-ocr-bar-fill', style: { width: `${percent}%` } })),
      currentChapter === null
        ? null
        : h('p', { className: 'md-book-ocr-current' }, format('bookOcrProgressCurrent', { code: currentChapter.code, title: bookOcrChapterTitle(currentChapter) })),
      progressPlanned === ''
        ? null
        : h('p', { className: 'md-book-ocr-note' }, progressPlanned),
      progressActual === ''
        ? null
        : h('p', { className: 'md-book-ocr-note' }, progressActual),
      prefixTokens > 0
        ? h('p', { className: 'md-book-ocr-note' }, format('bookOcrProgressPrefixTokens', { tokens: prefixTokens }))
        : null,
      run.error !== null && typeof run.error === 'object' && typeof run.error.message === 'string'
        ? h('p', { className: 'md-book-ocr-error', role: 'alert' }, run.error.message)
        : null,
      h('ul', { className: 'md-book-ocr-list' }, progressChapters.map(progressRow)),
      error === ''
        ? null
        : h('p', { className: 'md-book-ocr-error', role: 'alert' }, error),
      progressActions)

  return h(React.Fragment, null,
    trigger,
    view === 'plan'
      ? h(KitModal, {
        title: format('bookOcrPlanTitle'),
        onClose: planLoading ? undefined : closePlan,
        className: 'md-book-ocr-modal',
        children: planBody,
      })
      : null,
    view === 'progress'
      ? h(KitModal, {
        title: progressTitle,
        onClose: closeProgress,
        className: 'md-book-ocr-modal',
        children: progressBody,
      })
      : null)
}

export { OCR_BOOK_ICON }
