/**
 * N5: the silent review of pruned cards.
 *
 * Pruning downgrades a card: it leaves 精品 but stays in 全程 with its tombstone,
 * and comes back as a question after 1 / 3 / 7 / 30 days. This module is only
 * the review half — the Host owns the schedule and the tombstone:
 *
 *   GET  notebook?book&code&due=1  → { ok, notebook, due }
 *   POST notebook                  → { ok, notebook }
 *        { action: 'hide' | 'restore' | 'review', book, code, address, result? }
 *
 * A card is shown by address and page only; its blocks stay out of the DOM
 * until 「查看答案」 is pressed, so the review is recall, not recognition.
 * Every action re-reads the Host notebook — there is no local queue and no
 * localStorage: the notebook on disk is the durable record.
 *
 * The layer reuses the N2c/N4 reader-pane absolute panel and the `--pdf-*`
 * tokens; it adds no stylesheet, no modal system and no theme key.
 * @module dsh-pdf-workbench/client/features/notes/review
 */
import { errorText, request } from '../../shared/api.js'
import { KitButton } from '../../shared/kit.js'
import { format } from '../../shared/locale.js'
import { h, useEffect, useRef, useState } from '../../shared/react.js'
import { NoteIconButton } from './panel.js'

    /** One review round trip is a small JSON read/write, not a chapter render. */
    const REVIEW_TIMEOUT_MS = 15000

    /**
     * The floating layer's chrome: the same tokens as the N2c/N4 panels. This is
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
      overflowY: 'auto',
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
     * The side toolbar's notes row anchors the same panel to a full-width zone,
     * so `100%` is the whole toolbar width. The height is viewport-based because
     * the zone is one row tall: a percentage max-height would measure that row.
     */
    const ZONE_PANEL_STYLE = {
      ...PANEL_STYLE,
      top: 'calc(100% + 4px)',
      left: '8px',
      right: 'auto',
      width: 'min(640px, calc(100% - 24px))',
      maxHeight: 'min(72vh, calc(100vh - 240px))',
    }

    /** A chapter-page entry opens the same panel in the page flow, not floating. */
    const INLINE_PANEL_STYLE = {
      ...PANEL_STYLE,
      position: 'static',
      width: '100%',
      maxHeight: 'none',
    }

    /** The queue body scrolls on its own, so the panel's head/actions stay put. */
    const BODY_STYLE = {
      display: 'flex',
      flexDirection: 'column',
      gap: '8px',
      maxHeight: 'min(60vh, 520px)',
      overflowY: 'auto',
    }

    /** Secondary lines (progress, step, page). */
    const META_STYLE = {
      margin: 0,
      fontSize: '12px',
      lineHeight: '1.6',
      color: 'var(--pdf-text-sub, var(--dsw-alias-label-secondary))',
    }

    /** The address is the only prompt: a readable monospace line, no title. */
    const ADDRESS_STYLE = {
      margin: 0,
      padding: '10px 12px',
      fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace',
      fontSize: '15px',
      lineHeight: '1.5',
      wordBreak: 'break-all',
      background: 'var(--pdf-bg-sub, var(--dsw-alias-bg-layer-1))',
      border: '1px solid var(--pdf-border, var(--dsw-alias-border-l2))',
      borderRadius: '6px',
    }

    /** The revealed answer keeps the reader's card surface. */
    const ANSWER_STYLE = {
      display: 'flex',
      flexDirection: 'column',
      gap: '6px',
      margin: 0,
      padding: '10px 12px',
      border: '1px solid var(--pdf-border, var(--dsw-alias-border-l2))',
      borderRadius: '6px',
      background: 'var(--pdf-bg-sub, var(--dsw-alias-bg-layer-1))',
    }

    /**
     * The card's four actions: one row of circles, 2px apart, drawn on the card
     * itself — the row paints no container, so the buttons are the only shape.
     */
    const ROW_STYLE = {
      display: 'flex',
      alignItems: 'center',
      gap: '2px',
      flexWrap: 'wrap',
    }

    /* ------------------------------------------------------------- helpers -- */

    /** A trimmed string, or '' for anything else. */
    function textOf(value) {
      return typeof value === 'string' ? value.trim() : ''
    }

    /**
     * Whether a value is a plain object.
     * @param {unknown} value - anything.
     * @returns {value is Record<string, unknown>} true for a plain object.
     */
    function isRecord(value) {
      return value !== null && typeof value === 'object' && !Array.isArray(value)
    }

    /** A positive timestamp, or 0 when the value is unusable. */
    function stampOf(value) {
      const stamp = Number(value)
      return Number.isFinite(stamp) && stamp > 0 ? stamp : 0
    }

    /** A stamp for a comparison: the caller's time when usable, now otherwise. */
    function nowOf(value) {
      const stamp = stampOf(value)
      return stamp === 0 ? Date.now() : stamp
    }

    /** The cards of anything notebook-shaped, defensively read. */
    function cardsOf(notebook) {
      if (Array.isArray(notebook)) return notebook
      return isRecord(notebook) && Array.isArray(notebook.cards) ? notebook.cards : []
    }

    /**
     * The pruned cards whose silent review is due, earliest first.
     *
     * This mirrors `duePruned()` in the Host store on the read model: hidden,
     * not tombstoned, and `review.dueAt` reached. A visible card is not part of
     * this queue (it belongs to the normal reminder path, which this panel does
     * not own).
     * @param {unknown} notebook - the notebook read from the Host.
     * @param {number} [now] - the moment to compare against.
     * @returns {object[]} the due cards.
     */
    function dueCards(notebook, now) {
      const at = nowOf(now)
      return cardsOf(notebook)
        .filter(card => isRecord(card)
          && card.hidden === true
          && (card.deletedAt === null || card.deletedAt === undefined)
          && stampOf(isRecord(card.review) ? card.review.dueAt : 0) > 0
          && stampOf(/** @type {{ dueAt?: number }} */ (card.review).dueAt) <= at)
        .sort((left, right) => left.review.dueAt - right.review.dueAt || (String(left.id) < String(right.id) ? -1 : 1))
    }

    /**
     * The 1/3/7/30 ladder as one display line.
     * @param {unknown} review - one card's review state; anything unreadable reads as unscheduled.
     * @returns {string} e.g. 「第 2 档 · 3 天」, or 「未排期」.
     */
    function reviewStepText(review) {
      const days = isRecord(review) ? Math.trunc(Number(review.intervalDays)) : 0
      if (!Number.isFinite(days) || days <= 0) return format('noteReviewUnscheduled')
      const step = days >= 30 ? 4 : days >= 7 ? 3 : days >= 3 ? 2 : 1
      return format('noteReviewStep', { step, days })
    }

    /**
     * The GET that also returns the due queue.
     * @param {string} bookId - book id.
     * @param {string} code - chapter code.
     * @returns {string} `notebook?book=…&code=…&due=1`.
     */
    function duePath(bookId, code) {
      return `notebook?book=${encodeURIComponent(textOf(bookId))}&code=${encodeURIComponent(textOf(code))}&due=1`
    }

    /**
     * The body of one notebook action. `result` is only carried by `review`.
     * @param {'hide' | 'restore' | 'review'} action - the verb.
     * @param {string} bookId - book id.
     * @param {string} code - chapter code.
     * @param {string} address - P4 address.
     * @param {'pass' | 'fail'} [result] - review outcome.
     * @returns {object} the request body.
     */
    function notebookAction(action, bookId, code, address, result) {
      const body = { action, book: textOf(bookId), code: textOf(code), address: textOf(address) }
      if (action === 'review') body.result = result === 'fail' ? 'fail' : 'pass'
      return body
    }

    /**
     * Read the notebook together with its due queue.
     * @param {string} bookId - book id.
     * @param {string} code - chapter code.
     * @param {{ transport?: Function, now?: number }} [options] - a request transport and clock for tests.
     * @returns {Promise<{ notebook: object, due: object[] }>} the read model.
     */
    function fetchDue(bookId, code, options) {
      const book = textOf(bookId)
      const chapter = textOf(code)
      if (book === '' || chapter === '') {
        /** @type {Error & { code?: string }} */
        const failure = new Error('missing chapter')
        failure.code = 'missing-chapter'
        return Promise.reject(failure)
      }
      const transport = isRecord(options) && typeof options.transport === 'function' ? options.transport : request
      const now = isRecord(options) && stampOf(options.now) > 0 ? stampOf(options.now) : Date.now()
      return Promise.resolve(transport('GET', duePath(book, chapter), undefined, REVIEW_TIMEOUT_MS))
        .then(payload => {
          if (!isRecord(payload) || payload.ok !== true || !isRecord(payload.notebook)) {
            /** @type {Error & { code?: string }} */
            const failure = new Error('bad notebook payload')
            failure.code = 'bad-payload'
            throw failure
          }
          const due = Array.isArray(payload.due) ? payload.due : dueCards(payload.notebook, now)
          return { notebook: payload.notebook, due }
        })
    }

    /**
     * Send one notebook action and return the notebook the Host stored.
     * @param {object} body - `notebookAction` output.
     * @param {{ transport?: Function }} [options] - a request transport for tests.
     * @returns {Promise<object>} the stored notebook.
     */
    function postNotebook(body, options) {
      const transport = isRecord(options) && typeof options.transport === 'function' ? options.transport : request
      return Promise.resolve(transport('POST', 'notebook', body, REVIEW_TIMEOUT_MS))
        .then(payload => {
          if (!isRecord(payload) || payload.ok !== true || !isRecord(payload.notebook)) {
            /** @type {Error & { code?: string }} */
            const failure = new Error('bad notebook payload')
            failure.code = 'bad-payload'
            throw failure
          }
          return payload.notebook
        })
    }

    /**
     * Hide one card (the same verb the answer card's prune path may call).
     * @param {string} bookId - book id.
     * @param {string} code - chapter code.
     * @param {string} address - P4 address.
     * @param {{ transport?: Function }} [options] - a request transport for tests.
     * @returns {Promise<object>} the stored notebook.
     */
    function hideNotebookCard(bookId, code, address, options) {
      return postNotebook(notebookAction('hide', bookId, code, address), options)
    }

    /**
     * Restore one pruned card to both views; its review schedule is cleared by
     * the Host.
     * @param {string} bookId - book id.
     * @param {string} code - chapter code.
     * @param {string} address - P4 address.
     * @param {{ transport?: Function }} [options] - a request transport for tests.
     * @returns {Promise<object>} the stored notebook.
     */
    function restoreNotebookCard(bookId, code, address, options) {
      return postNotebook(notebookAction('restore', bookId, code, address), options)
    }

    /**
     * Record one review (`pass` moves the ladder, `fail` resets it).
     * @param {string} bookId - book id.
     * @param {string} code - chapter code.
     * @param {string} address - P4 address.
     * @param {'pass' | 'fail'} result - the answer.
     * @param {{ transport?: Function }} [options] - a request transport for tests.
     * @returns {Promise<object>} the stored notebook.
     */
    function reviewNotebookCard(bookId, code, address, result, options) {
      return postNotebook(notebookAction('review', bookId, code, address, result), options)
    }

    /**
     * The readable text of one block, for the revealed answer. The blocks keep
     * their schema; this only joins the fields a reader can see.
     * @param {unknown} block - one stored block.
     * @returns {string} title, text and named fields, in that order.
     */
    function blockText(block) {
      if (!isRecord(block)) return ''
      const fields = isRecord(block.fields)
        ? Object.values(block.fields).filter(value => typeof value === 'string')
        : []
      return [textOf(block.title), textOf(block.text), ...fields.map(value => value.trim())]
        .filter(value => value !== '')
        .join(' · ')
    }

    /* ----------------------------------------------------------- surface -- */

    /**
     * The card under review: address and page first, content only after
     * 「查看答案」. Exported so the plain-Node test can pin that order.
     * @param {{ card: object, revealed?: boolean, busy?: boolean, onReveal?: Function, onPass?: Function, onFail?: Function, onRestore?: Function }} props - the card and its handlers.
     * @returns {import('react').ReactElement} the card view.
     */
    function ReviewCard(props) {
      const card = isRecord(props.card) ? props.card : {}
      const revealed = props.revealed === true
      const busy = props.busy === true
      const page = Math.round(Number(card.page))
      const shownPage = Number.isFinite(page) && page >= 1 ? page : 0
      const blocks = Array.isArray(card.blocks) ? card.blocks : []
      return h('div', { className: 'md-note-review-card', 'data-note-review-card': textOf(card.address) },
        h('p', { style: META_STYLE }, reviewStepText(card.review)),
        h('p', { style: ADDRESS_STYLE }, textOf(card.address)),
        shownPage > 0
          ? h('p', { style: META_STYLE, 'data-note-review-page': String(shownPage) }, format('bookmarkPage', { page: shownPage }))
          : null,
        revealed
          ? h('div', { style: ANSWER_STYLE, 'data-note-review-answer': 'true', role: 'region', 'aria-label': revealed ? format('noteReviewHideAnswer') : format('noteReviewAnswer') },
            ...(blocks.length === 0
              ? [h('p', { key: 'empty', style: { margin: 0 } }, format('noteReviewEmptyAnswer'))]
              : blocks.map((block, index) => {
                const text = blockText(block)
                return text === ''
                  ? null
                  : h('p', { key: `block-${index}`, style: { margin: 0 } }, text)
              }))
          )
          : null,
        h('div', { style: ROW_STYLE },
          h(NoteIconButton, {
            icon: 'remember',
            className: 'md-note-review-pass',
            label: format('noteReviewRemember'),
            disabled: busy,
            onClick: () => { if (typeof props.onPass === 'function') props.onPass() },
          }),
          h(NoteIconButton, {
            icon: 'forget',
            className: 'md-note-review-fail',
            label: format('noteReviewForget'),
            disabled: busy,
            onClick: () => { if (typeof props.onFail === 'function') props.onFail() },
          }),
          h(NoteIconButton, {
            icon: 'answer',
            className: 'md-note-review-answer',
            label: revealed ? format('noteReviewHideAnswer') : format('noteReviewAnswer'),
            expanded: revealed ? 'true' : 'false',
            disabled: busy,
            onClick: () => { if (typeof props.onReveal === 'function') props.onReveal() },
          }),
          h(NoteIconButton, {
            icon: 'restore',
            className: 'md-note-review-restore',
            label: format('noteReviewRestore'),
            disabled: busy,
            onClick: () => { if (typeof props.onRestore === 'function') props.onRestore() },
          })
        )
      )
    }

    /**
     * The panel body: loading, failed, the current card, or the empty/done
     * state. Exported so the plain-Node test can render the finished state
     * without a browser effect.
     * @param {{ state?: string, error?: string, due?: object[], total?: number | null, revealed?: boolean, busy?: boolean, actionError?: string, onReveal?: Function, onPass?: Function, onFail?: Function, onRestore?: Function }} props - the queue.
     * @returns {import('react').ReactElement} the body.
     */
    function ReviewQueue(props) {
      const state = props.state === 'failed' || props.state === 'ready' ? props.state : 'loading'
      const due = Array.isArray(props.due) ? props.due : []
      const total = typeof props.total === 'number' && Number.isFinite(props.total) ? props.total : null
      const card = state === 'ready' && due.length > 0 ? due[0] : null
      const done = state === 'ready' && total !== null ? Math.max(0, total - due.length) : 0
      if (state === 'loading') {
        return h('p', { className: 'md-shelf-sub', role: 'status', style: META_STYLE }, format('noteReviewLoading'))
      }
      if (state === 'failed') {
        return h('p', { className: 'md-alert-text', role: 'alert' },
          format('noteReviewFailed', { message: textOf(props.error) }))
      }
      if (card === null) {
        return h('div', { className: 'md-note-review-empty', 'data-note-review-empty': 'true' },
          h('p', { style: { margin: 0 } }, done > 0 ? format('noteReviewDone') : format('noteReviewEmpty')),
          done > 0
            ? h('p', { style: META_STYLE }, format('noteReviewProgress', { done, total: total ?? done }))
            : null
        )
      }
      return h('div', { className: 'md-note-review-body' },
        h('p', { style: META_STYLE },
          format('noteReviewProgress', { done, total: total === null ? done + due.length : total })),
        h(ReviewCard, {
          card,
          revealed: props.revealed === true,
          busy: props.busy === true,
          onReveal: props.onReveal,
          onPass: () => { if (typeof props.onPass === 'function') props.onPass(card) },
          onFail: () => { if (typeof props.onFail === 'function') props.onFail(card) },
          onRestore: () => { if (typeof props.onRestore === 'function') props.onRestore(card) },
        }),
        textOf(props.actionError) === ''
          ? null
          : h('p', { className: 'md-alert-text', role: 'alert' }, textOf(props.actionError))
      )
    }

    /**
     * The review panel: one due card at a time, refreshed from the Host after
     * every answer. `phase.state` drives loading / failed / ready. `zone` is set
     * by the side toolbar's notes row: the panel then uses the full-width zone
     * geometry.
     * @param {{ bookId: string, code: string, onClose?: Function, onChanged?: Function, transport?: Function, zone?: boolean, inline?: boolean }} props - the chapter, the close/refresh handlers, an optional test transport, the optional zone anchor and the chapter page's in-flow mode.
     * @returns {import('react').ReactElement} the panel.
     */
    function NotesReviewPanel(props) {
      const bookId = textOf(props.bookId)
      const code = textOf(props.code)
      const close = typeof props.onClose === 'function' ? props.onClose : () => {}
      const transport = typeof props.transport === 'function' ? { transport: props.transport } : undefined
      const [phase, setPhase] = useState({ state: 'loading', due: [], error: '' })
      const [total, setTotal] = useState(null)
      const [revealed, setRevealed] = useState(false)
      const [busy, setBusy] = useState(false)
      const [actionError, setActionError] = useState('')
      const root = useRef(null)
      const mounted = useRef(true)

      useEffect(() => {
        mounted.current = true
        return () => { mounted.current = false }
      }, [])

      useEffect(() => {
        const node = root.current
        if (node !== null && node !== undefined && typeof node.focus === 'function') node.focus()
      }, [])

      useEffect(() => {
        let cancelled = false
        setPhase({ state: 'loading', due: [], error: '' })
        setRevealed(false)
        void fetchDue(bookId, code, transport).then(result => {
          if (cancelled || !mounted.current) return
          setPhase({ state: 'ready', due: result.due, error: '' })
          setTotal(previous => (previous === null ? result.due.length : previous))
        }, reason => {
          if (cancelled || !mounted.current) return
          setPhase({ state: 'failed', due: [], error: errorText(reason) })
        })
        return () => { cancelled = true }
      }, [bookId, code])

      const refresh = () => fetchDue(bookId, code, transport).then(result => {
        if (!mounted.current) return
        setPhase({ state: 'ready', due: result.due, error: '' })
        setTotal(previous => (previous === null ? result.due.length : Math.max(previous, result.due.length)))
        setRevealed(false)
      }, reason => {
        if (!mounted.current) return
        setPhase({ state: 'failed', due: [], error: errorText(reason) })
      })

      const run = async action => {
        setBusy(true)
        setActionError('')
        try {
          await action()
          await refresh()
          if (mounted.current && typeof props.onChanged === 'function') props.onChanged()
        } catch (reason) {
          if (mounted.current) setActionError(errorText(reason))
        } finally {
          if (mounted.current) setBusy(false)
        }
      }

      const body = h('div', { className: 'md-note-review-list', style: BODY_STYLE }, h(ReviewQueue, {
        state: phase.state,
        error: phase.error,
        due: phase.due,
        total,
        revealed,
        busy,
        actionError,
        onReveal: () => setRevealed(value => !value),
        onPass: target => { void run(() => reviewNotebookCard(bookId, code, target.address, 'pass', transport)) },
        onFail: target => { void run(() => reviewNotebookCard(bookId, code, target.address, 'fail', transport)) },
        onRestore: target => { void run(() => restoreNotebookCard(bookId, code, target.address, transport)) },
      }))

      return h('section', {
        className: 'md-note-review-panel',
        'data-note-review': phase.state,
        role: 'dialog',
        'aria-modal': 'false',
        'aria-label': format('noteReview'),
        tabIndex: -1,
        ref: root,
        style: props.inline === true ? INLINE_PANEL_STYLE : (props.zone === true ? ZONE_PANEL_STYLE : PANEL_STYLE),
        onKeyDown: event => {
          if (event.key !== 'Escape') return
          event.stopPropagation()
          close()
        },
      },
        h('div', { className: 'md-modal-head' },
          h('h3', { className: 'md-env-title' }, format('noteReview')),
          h(KitButton, {
            type: 'button', className: 'md-btn md-btn-small md-btn-ghost',
            title: format('close'), 'aria-label': format('close'),
            onClick: close,
          }, '×')
        ),
        body,
        h('div', { className: 'md-settings-actions', style: { justifyContent: 'flex-end', paddingTop: 0 } },
          h(KitButton, { type: 'button', className: 'md-btn md-btn-ghost', onClick: close }, format('close'))
        )
      )
    }

    /**
     * The reader-bar entry. It probes the due queue once per chapter so the
     * button can say how much is waiting and stay disabled when nothing is due
     * (a failed probe stays clickable: the panel explains the Host error).
     * @param {{ bookId: string, code: string, open?: boolean, onToggle?: Function, transport?: Function }} props - the chapter and the optional controlled open state.
     * @returns {import('react').ReactElement} the entry.
     */
    function NotesReviewButton(props) {
      const bookId = textOf(props.bookId)
      const code = textOf(props.code)
      const onToggle = typeof props.onToggle === 'function' ? props.onToggle : null
      const controlled = onToggle !== null
      const [selfOpen, setSelfOpen] = useState(false)
      const [due, setDue] = useState(null)
      const mounted = useRef(true)
      const open = controlled ? props.open === true : selfOpen
      const transport = typeof props.transport === 'function' ? { transport: props.transport } : undefined

      const probe = () => {
        void fetchDue(bookId, code, transport).then(result => {
          if (mounted.current) setDue(result.due.length)
        }, () => {
          if (mounted.current) setDue(null)
        })
      }

      useEffect(() => {
        mounted.current = true
        setDue(null)
        probe()
        return () => { mounted.current = false }
      }, [bookId, code])

      const known = due !== null
      const empty = due === 0
      const toggle = () => {
        if (onToggle !== null) {
          onToggle()
          if (open) probe()
          return
        }
        setSelfOpen(value => {
          if (value) probe()
          return !value
        })
      }
      const title = !known
        ? format('noteReviewHint')
        : empty
          ? format('noteReviewEmpty')
          : format('noteReviewDue', { n: due })
      return h(KitButton, {
        type: 'button',
        className: 'md-btn md-btn-small md-note-review-open',
        disabled: empty,
        title,
        'aria-label': format('noteReview'),
        'aria-haspopup': 'dialog',
        'aria-expanded': open ? 'true' : 'false',
        'data-note-review-due': known ? String(due) : '',
        onClick: toggle,
      }, empty ? format('noteReview') : known ? `${format('noteReview')} ${due}` : format('noteReview'))
    }

export {
  REVIEW_TIMEOUT_MS,
  NotesReviewButton,
  NotesReviewPanel,
  ReviewCard,
  ReviewQueue,
  blockText,
  dueCards,
  duePath,
  fetchDue,
  hideNotebookCard,
  notebookAction,
  postNotebook,
  restoreNotebookCard,
  reviewNotebookCard,
  reviewStepText,
}
