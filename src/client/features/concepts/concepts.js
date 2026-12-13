/**
 * The concept actions under an assistant answer: one compact「懂了吗」row per
 * concept the answer marked. ✔ records the reader as already knowing it (the
 * row turns grey); × records it as not learned yet and puts a focused question
 * about that concept into the composer.
 *
 * The chat shell exposes one action row per finalized assistant message, not
 * one per Markdown block. The Q&A seed therefore asks the model to call
 * `concept_mark` after every explanation block; this row lists the marks made
 * since the previous row, in the order they were made.
 *
 * @module dsh-pdf-workbench/client/features/concepts/concepts
 */

import { errorText, request } from '../../shared/api.js'
import { format } from '../../shared/locale.js'
import { h, useEffect, useState } from '../../shared/react.js'
import { beginPrefill, parseSessionTitle, sessionService } from '../sessions/state.js'

    /** The highest mark timestamp already shown by an action row, per session. */
    const conceptSeenAt = new Map()

    /** A message's chosen concepts, so a remount does not re-consume later marks. */
    const conceptSnapshots = new Map()

    /**
     * Whether the × verdict still asks through the host's composer.
     *
     * B8: the row also lives inside this plugin's own chat pane, which has its
     * own draft store and no host composer, so it hands the question back as an
     * `onAsk` callback. A row without one (the host's action slot, a direct
     * mount) keeps the old `beginPrefill` path.
     * @param {{ onAsk?: unknown }} [props] - the row's props.
     * @returns {boolean} true when `beginPrefill` is the one that takes the text.
     */
    function shouldAskViaComposer(props) {
      const source = props !== null && typeof props === 'object' ? props : {}
      return typeof source.onAsk !== 'function'
    }

    /**
     * The per-message「懂了吗」row.
     * @param {{ sessionId?: string, messageId?: string, last?: boolean, onAsk?: (text: string) => void }} props - the session, the durable message the row belongs to, whether it is the newest settled answer, and the composer that takes a × question.
     * @returns {import('react').ReactElement | null} the action row.
     */
    function ConceptAction(props) {
      const sessionId = typeof props.sessionId === 'string' ? props.sessionId : ''
      const messageId = typeof props.messageId === 'string' ? props.messageId : ''
      // The manual「＋ 添加概念」entry is one per conversation, not one per
      // answer: an older answer without marks must not paint another empty
      // line. The pane marks its newest settled answer, so a reader who wants
      // to add a mark by hand still has exactly one place to do it.
      const last = props.last === true
      // The pane's own composer, when there is one; the host path is chosen once
      // per render so the × branch cannot disagree with its own decision rule.
      const onAsk = typeof props.onAsk === 'function' ? props.onAsk : null
      const askViaComposer = shouldAskViaComposer({ onAsk })
      const snapshotKey = `${sessionId}|${messageId === '' ? 'session' : messageId}`
      const [items, setItems] = useState(() => conceptSnapshots.get(snapshotKey) ?? null)
      const [book, setBook] = useState('')
      const [code, setCode] = useState('')
      const [busy, setBusy] = useState('')
      const [notice, setNotice] = useState('')
      // A chapter session whose answer carries no concept marks still offers a
      // manual picker: the model is asked to call `concept_mark`, but a prompt
      // it ignored must not look like a missing feature.
      const [chapter, setChapter] = useState(null)
      const [noMarks, setNoMarks] = useState(false)
      const [manualOpen, setManualOpen] = useState(false)
      const [choices, setChoices] = useState(null)
      const [nameDraft, setNameDraft] = useState('')
      const [manualNotice, setManualNotice] = useState('')

      useEffect(() => {
        if (sessionId === '') return undefined
        let cancelled = false
        const cached = conceptSnapshots.get(snapshotKey)
        void request('GET', `concepts/session?session=${encodeURIComponent(sessionId)}`).then(payload => {
          if (cancelled) return
          const list = Array.isArray(payload.items) ? payload.items : []
          const nextBook = typeof payload.book === 'string' ? payload.book : ''
          const nextCode = typeof payload.code === 'string' ? payload.code : ''
          setBook(nextBook)
          setCode(nextCode)
          setNoMarks(list.length === 0)
          if (nextBook !== '' && nextCode !== '') {
            setChapter({ book: nextBook, code: nextCode })
          } else {
            // The host can resolve the chapter through the durable link; when it
            // cannot, the title still names the chapter for normal book ids.
            const sessions = sessionService()
            const snapshot = sessions !== null && sessions.list !== undefined && typeof sessions.list.getSnapshot === 'function'
              ? sessions.list.getSnapshot()
              : null
            const summary = snapshot !== null && snapshot.byId !== undefined ? snapshot.byId[sessionId] : undefined
            const parsed = parseSessionTitle(summary === undefined ? '' : summary.title)
            if (parsed !== null && parsed.mode !== null) {
              setChapter({ book: parsed.bookKey, code: parsed.code })
              setBook(parsed.bookKey)
              setCode(parsed.code)
            }
          }
          if (cached !== undefined) {
            setItems(cached)
            return
          }
          const since = conceptSeenAt.get(sessionId) ?? 0
          const fresh = list
            .filter(item => Number(item.at) > since && item.state !== 'known')
            .sort((left, right) => Number(left.at) - Number(right.at))
            .slice(0, 6)
          conceptSnapshots.set(snapshotKey, fresh)
          const newest = list.reduce((max, item) => Math.max(max, Number(item.at) || 0), since)
          conceptSeenAt.set(sessionId, newest)
          setItems(fresh)
        }).catch(() => {
          if (!cancelled) {
            setItems([])
            setNoMarks(true)
          }
        })
        return () => { cancelled = true }
      }, [sessionId, snapshotKey])

      // Escape closes the picker without reaching the conversation.
      useEffect(() => {
        if (!manualOpen) return undefined
        const onKey = event => {
          if (event.key === 'Escape') {
            event.preventDefault()
            setManualOpen(false)
          }
        }
        document.addEventListener('keydown', onKey, true)
        return () => document.removeEventListener('keydown', onKey, true)
      }, [manualOpen])

      // 2026-12-13: a concepts request that has not come back yet must not hide
      // the whole row — the reader used to lose the「懂了吗」line whenever the
      // host was slow, and the answer then looked like the feature was gone.
      // The newest answer paints its prompt while the list is in flight; the
      // chips (or the「＋」entry) replace it the moment the payload lands. Older
      // answers keep waiting silently: an empty line under every answer is
      // worse than one that appears together with its marks.
      if (items === null) {
        if (!last) return null
        return h('div', { className: 'md-concept-action' },
          h('span', { className: 'md-concept-prompt', title: format('conceptActionHint') }, format('conceptUnderstood')))
      }

      /**
       * Open the manual picker and load the chapter's ledger as suggestions.
       * @returns {Promise<void>} completion.
       */
      const toggleManual = async () => {
        if (manualOpen) {
          setManualOpen(false)
          return
        }
        setManualOpen(true)
        setManualNotice('')
        if (choices !== null || chapter === null) return
        try {
          const payload = await request('GET', `concepts?book=${encodeURIComponent(chapter.book)}&code=${encodeURIComponent(chapter.code)}`)
          setChoices(Array.isArray(payload.concepts) ? payload.concepts.slice(0, 8) : [])
        } catch {
          setChoices([])
        }
      }

      /**
       * Put one concept into this answer's row. The ledger is written only when
       * the reader presses ✔ or ×, exactly like a model-marked chip.
       * @param {unknown} value - the concept name.
       * @returns {void}
       */
      const addConcept = value => {
        const name = String(value ?? '').replace(/\s+/gu, ' ').trim().slice(0, 80)
        if (name === '') {
          setManualNotice(format('conceptNameRequired'))
          return
        }
        if (items.some(item => item.name.toLowerCase() === name.toLowerCase())) {
          setManualNotice(format('conceptAlreadyListed'))
          return
        }
        const next = [...items, { name, state: 'shaky', at: Date.now() }]
        setItems(next)
        conceptSnapshots.set(snapshotKey, next)
        setNoMarks(false)
        setNameDraft('')
        setManualOpen(false)
        setManualNotice('')
      }

      if (items.length === 0) {
        if (!last || !noMarks || chapter === null) return null
        return h('div', { className: 'md-concept-action md-concept-empty' },
          h('button', {
            type: 'button',
            className: 'md-concept-add',
            'aria-expanded': manualOpen ? 'true' : 'false',
            title: format('conceptAddHint'),
            onClick: () => { void toggleManual() },
          }, `＋ ${format('conceptAdd')}`),
          manualOpen
            ? h('div', { className: 'md-concept-pop md-concept-manual', role: 'dialog', 'aria-label': format('conceptAdd') },
              h('span', { className: 'md-concept-pop-title' }, format('conceptAddHint')),
              choices === null
                ? null
                : choices.length === 0
                  ? null
                  : h('div', { className: 'md-concept-chips' }, choices.map(entry => h('button', {
                    key: entry.name,
                    type: 'button',
                    className: 'md-concept-chip',
                    onClick: () => addConcept(entry.name),
                  }, entry.name))),
              h('div', { className: 'md-concept-manual-row' },
                h('input', {
                  className: 'md-concept-input',
                  value: nameDraft,
                  maxLength: 80,
                  placeholder: format('conceptNamePlaceholder'),
                  'aria-label': format('conceptNamePlaceholder'),
                  onChange: event => setNameDraft(event.target.value),
                  onKeyDown: event => {
                    if (event.key === 'Enter') {
                      event.preventDefault()
                      addConcept(nameDraft)
                    }
                  },
                }),
                h('button', {
                  type: 'button',
                  className: 'md-concept-chip md-concept-manual-add',
                  title: format('conceptAddSubmit'),
                  'aria-label': format('conceptAddSubmit'),
                  onClick: () => addConcept(nameDraft),
                }, '＋')),
              manualNotice === '' ? null : h('span', { className: 'md-concept-pop-notice', role: 'status' }, manualNotice))
            : null)
      }

      /**
       * Record one verdict for one concept and update the row in place.
       * @param {{ name: string, state: string }} item - the concept.
       * @param {'known' | 'shaky' | 'unknown'} state - the reader's verdict.
       * @returns {Promise<void>} completion.
       */
      const mark = async (item, state) => {
        if (busy !== '' || item.state === state) return
        setBusy(item.name)
        setNotice('')
        try {
          await request('POST', 'concepts/mark', { book, code, session: sessionId, names: [item.name], state })
          const next = items.map(entry => (entry.name === item.name ? { ...entry, state } : entry))
          setItems(next)
          conceptSnapshots.set(snapshotKey, next)
          setNotice(format('conceptMarked'))
        } catch (reason) {
          setNotice(`${format('conceptMarkFailed')}${errorText(reason)}`)
        } finally {
          setBusy('')
        }
      }

      /**
       * Record "not learned" and ask a question about this concept. The mark is
       * written first so the ledger is correct even when no composer takes the
       * text. A row inside this plugin's chat hands the question to `onAsk`
       * (the pane appends it to the slot's unsent draft and sends nothing); a
       * row without one still asks through the host's `beginPrefill`.
       * @param {{ name: string, state: string }} item - the concept.
       * @returns {Promise<void>} completion.
       */
      const ask = async item => {
        if (busy !== '') return
        setBusy(item.name)
        setNotice('')
        try {
          await request('POST', 'concepts/mark', { book, code, session: sessionId, names: [item.name], state: 'unknown' })
          const next = items.map(entry => (entry.name === item.name ? { ...entry, state: 'unknown' } : entry))
          setItems(next)
          conceptSnapshots.set(snapshotKey, next)
          const question = format('conceptQuestionLead', { name: item.name })
          if (askViaComposer === true) {
            const prefill = await beginPrefill(sessionId, question, 'append')
            if (prefill.reference !== null) {
              try { prefill.reference.release() } catch { /* already released */ }
            }
            if (!prefill.applied) setNotice(format('conceptAskFailed'))
          } else if (onAsk !== null) {
            try {
              onAsk(question)
            } catch (reason) {
              setNotice(`${format('conceptAskFailed')}${errorText(reason)}`)
            }
          }
        } catch (reason) {
          setNotice(`${format('conceptMarkFailed')}${errorText(reason)}`)
        } finally {
          setBusy('')
        }
      }

      return h('div', { className: 'md-concept-action' },
        h('span', { className: 'md-concept-prompt', title: format('conceptActionHint') }, format('conceptUnderstood')),
        items.map(item => h('span', {
          key: item.name,
          className: 'md-concept-item',
          'data-state': item.state,
        },
          h('span', { className: 'md-concept-name' }, item.name),
          h('button', {
            type: 'button',
            className: 'md-concept-verdict md-concept-known',
            disabled: busy !== '' || item.state === 'known',
            title: format('conceptKnownMark'),
            'aria-label': `${format('conceptKnownMark')}：${item.name}`,
            onClick: () => { void mark(item, 'known') },
          }, '✔'),
          h('button', {
            type: 'button',
            className: 'md-concept-verdict md-concept-shaky',
            disabled: busy !== '' || item.state === 'shaky',
            title: format('conceptShakyMark'),
            'aria-label': `${format('conceptShakyMark')}：${item.name}`,
            onClick: () => { void mark(item, 'shaky') },
          }, '?'),
          h('button', {
            type: 'button',
            className: 'md-concept-verdict md-concept-ask',
            disabled: busy !== '' || item.state === 'unknown',
            title: format('conceptAsk'),
            'aria-label': `${format('conceptAsk')}：${item.name}`,
            onClick: () => { void ask(item) },
          }, '×'))),
        notice === '' ? null : h('span', { className: 'md-concept-notice', role: 'status' }, notice))
    }

export {
  ConceptAction,
  shouldAskViaComposer,
}
