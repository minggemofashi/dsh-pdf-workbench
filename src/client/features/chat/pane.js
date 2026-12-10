/**
 * P3: the read-only chat tab of a chapter (visible by default).
 *
 * The pane is a preview of the chapter's conversations: it lists the chapter's
 * sessions, retains the chosen one and renders the events the workbench
 * already receives. It never sends, cancels or opens the native session page;
 * the composer and streaming are the next slice. The `＋` menu offers it in
 * both panes, so nothing here is gated by a switch or a storage flag.
 * @module dsh-pdf-workbench/client/features/chat/pane
 */

import { useSessionList, sessionService } from '../sessions/state.js'
import { buildSessionIndex } from '../sessions/index.js'
import { ALL_MODES, TITLE_MODE } from '../../shared/session-modes.js'
import { format, useT } from '../../shared/locale.js'
import { h, useEffect, useMemo, useState } from '../../shared/react.js'

    /**
     * The text blocks of one message content.
     * @param {*} content - a `ContentBlock[]`, a string, or garbage.
     * @returns {string} the concatenated text.
     */
    function textOfContent(content) {
      if (typeof content === 'string') return content
      if (!Array.isArray(content)) return ''
      let text = ''
      for (const block of content) {
        if (typeof block === 'string') {
          text += block
          continue
        }
        if (block === null || typeof block !== 'object') continue
        if (block.type === 'text' && typeof block.text === 'string') text += block.text
      }
      return text
    }

    /**
     * The text of a `user/message` / `assistant/message` event.
     *
     * The real DSH shape is `event.data.content` for a user message and
     * `event.data.message.content` for an assistant message; the flatter
     * `event.message.content` / `event.content` are accepted as fallbacks so a
     * minor projection change cannot blank the preview.
     * @param {object} event - a SessionEvent.
     * @returns {string} the text, or ''.
     */
    function messageTextOf(event) {
      const data = event.data !== null && typeof event.data === 'object' ? event.data : null
      const candidates = [data?.message, data, event.message, event]
      for (const candidate of candidates) {
        if (candidate === null || candidate === undefined || typeof candidate !== 'object') continue
        const text = textOfContent(candidate.content)
        if (text !== '') return text
      }
      return ''
    }

    /**
     * The text a live stream chunk adds. `text-delta` is the normal shape; a
     * `block-end` text block is only used when the run carried no delta (a
     * replayed opening), because otherwise it would duplicate the same text.
     * @param {*} chunk - the `assistant/live-chunk` chunk.
     * @param {boolean} hasDelta - whether this live row already saw a text delta.
     * @returns {string} the added text, or ''.
     */
    function liveTextOf(chunk, hasDelta) {
      if (chunk === null || typeof chunk !== 'object') return ''
      if (chunk.type === 'text-delta' && typeof chunk.text === 'string') return chunk.text
      if (hasDelta === true) return ''
      const block = chunk.type === 'block-end' ? chunk.block : null
      if (block !== null && typeof block === 'object' && block.type === 'text' && typeof block.text === 'string') {
        return block.text
      }
      return ''
    }

    /** What a live row says before (or instead of) its first text delta. */
    const STREAMING_TEXT = '生成中…'

    /**
     * An empty reducer result, also the initial render state.
     * @returns {{ messages: Array<object>, streaming: boolean, hasMore: boolean }} the view.
     */
    function emptyChatView() {
      return { messages: [], streaming: false, hasMore: false }
    }

    /**
     * Reduce one `SessionEventWindow` to the lines a compact chat list shows.
     *
     * Pure and stateless: the window is the authority, so `append`, `prepend`
     * and `replace` all render the entries currently in it. `settle-assistant`
     * is special because its durable entry may not be in `entries` yet: the
     * entry is added when present, and a live row for the same turn/step is
     * dropped so the final message wins. Every unrecognised shape falls back to
     * `生成中…` for the live row and keeps the durable messages.
     * @param {*} eventWindow - `SessionEventWindow` (or garbage).
     * @returns {{ messages: Array<object>, streaming: boolean, hasMore: boolean }} the view.
     */
    function chatMessages(eventWindow) {
      const view = emptyChatView()
      if (eventWindow === null || typeof eventWindow !== 'object') return view
      const change = eventWindow.change !== null && typeof eventWindow.change === 'object'
        ? eventWindow.change
        : null
      view.hasMore = eventWindow.hasMore === true
      let entries = Array.isArray(eventWindow.entries) ? eventWindow.entries : []
      if (entries.length === 0 && change !== null && Array.isArray(change.entries)) entries = change.entries
      const messages = []
      const live = new Map()
      const settled = new Set()
      const seen = new Set()

      /** Remember one durable event exactly once (seq may repeat across a re-render). */
      const markSeen = event => {
        const seq = event === null || typeof event !== 'object' ? undefined : event.seq
        if (typeof seq === 'number' || typeof seq === 'string') {
          const key = `seq:${seq}`
          if (seen.has(key)) return false
          seen.add(key)
        }
        return true
      }

      /** Add one durable user/assistant message. */
      const pushMessage = event => {
        const type = event.type
        if (type !== 'user/message' && type !== 'assistant/message') return
        if (!markSeen(event)) return
        const data = event.data !== null && typeof event.data === 'object' ? event.data : {}
        // A tool-only assistant message has no text but still settles its live
        // row; record the turn/step before the empty-text early return.
        if (type === 'assistant/message') settled.add(`${data.turn ?? ''}|${data.step ?? ''}`)
        const text = messageTextOf(event)
        if (text === '') return
        const role = type === 'user/message' ? 'user' : 'assistant'
        const seq = typeof event.seq === 'number' || typeof event.seq === 'string' ? event.seq : messages.length
        messages.push({ key: `msg:${seq}`, role, text, streaming: false })
      }

      /** A `transient assistant/live-chunk` row accumulates into one streaming line. */
      const pushLive = (event, index) => {
        const data = event.data !== null && typeof event.data === 'object' ? event.data : {}
        const attemptId = typeof data.attemptId === 'string' && data.attemptId !== '' ? data.attemptId : ''
        const turn = data.turn === undefined ? '' : data.turn
        const step = data.step === undefined ? '' : data.step
        const key = attemptId !== '' ? `live:${attemptId}` : `live:${turn}|${step}|${index}`
        const current = live.get(key) ?? { key, attemptId, turn, step, text: '', hasDelta: false }
        const added = liveTextOf(data.chunk, current.hasDelta)
        if (added !== '') {
          current.text += added
          if (data.chunk !== null && typeof data.chunk === 'object' && data.chunk.type === 'text-delta') {
            current.hasDelta = true
          }
        }
        live.set(key, current)
      }

      for (let index = 0; index < entries.length; index += 1) {
        const entry = entries[index]
        if (entry === null || typeof entry !== 'object') continue
        const event = entry.event
        if (event === null || typeof event !== 'object') continue
        if (typeof event.type !== 'string') continue
        if (entry.type === 'event') {
          if (event.type === 'user/message' || event.type === 'assistant/message') pushMessage(event)
        } else if (entry.type === 'transient' && event.type === 'assistant/live-chunk') {
          pushLive(event, index)
        }
      }

      // The settlement may arrive before the window lists its durable entry; add
      // it so a fast final message is not lost, and remember the final row.
      let abandonedAttempt = ''
      if (change !== null && change.kind === 'settle-assistant') {
        const entry = change.entry !== null && typeof change.entry === 'object' ? change.entry : null
        if (entry !== null && entry.type === 'event' && entry.event !== null && typeof entry.event === 'object') {
          const settledEvent = entry.event
          if (settledEvent.type === 'assistant/attempt') {
            const data = settledEvent.data !== null && typeof settledEvent.data === 'object' ? settledEvent.data : {}
            settled.add(`${data.turn ?? ''}|${data.step ?? ''}`)
          } else {
            pushMessage(settledEvent)
          }
        } else if (typeof change.attemptId === 'string' && change.attemptId !== '') {
          // Abandoned/interrupted attempt: its transient row disappears; the
          // durable messages already in the window stay.
          abandonedAttempt = change.attemptId
        }
      }

      // One live row per attempt/turn-step, and only while no final assistant
      // message for that turn/step exists. An unparseable chunk still yields a
      // visible `生成中…` row, never a dropped one.
      for (const item of live.values()) {
        if (abandonedAttempt !== '' && item.attemptId === abandonedAttempt) continue
        if (settled.has(`${item.turn}|${item.step}`)) continue
        const text = item.text
        messages.push({
          key: item.key,
          role: 'assistant',
          text: text.trim() === '' ? STREAMING_TEXT : text,
          streaming: true,
        })
      }

      view.messages = messages
      view.streaming = messages.some(message => message.streaming === true)
      return view
    }

    /**
     * The current chapter's sessions, as `{ id, mode, modeText, title, running, updatedAt }`.
     *
     * `buildSessionIndex` is the one index the session panel already uses; the
     * pane feeds it a synthetic one-chapter book (titles carry the book id in
     * the current create path, and the book title for older ones) and reads back
     * the chapter bucket. Only chapter sessions are listed: artifact sessions
     * live in `byArtifact` and deliberately do not appear here.
     * @param {object|null} list - `SessionListState` from `useSessionList`.
     * @param {string} bookId - current book id.
     * @param {string} bookTitle - current book title (old titles), may be ''.
     * @param {string} code - current chapter code.
     * @returns {Array<{ id: string, mode: string, modeText: string, title: string, running: boolean, updatedAt: number }>} rows, newest first.
     */
    function chapterSessionOptions(list, bookId, bookTitle, code) {
      if (typeof bookId !== 'string' || bookId === '' || typeof code !== 'string' || code === '') return []
      const titles = []
      if (bookId !== '') titles.push(bookId)
      if (typeof bookTitle === 'string' && bookTitle !== '' && bookTitle !== bookId) titles.push(bookTitle)
      const books = titles.map(title => ({ id: bookId, title, chapters: [{ code, title: '' }] }))
      const index = buildSessionIndex(list, books, '', {}, new Set(), new Set(), {})
      const groups = index.byChapter.get(`${bookId}|${code}`)
      if (groups === undefined || groups === null) return []
      const rows = []
      const seen = new Set()
      for (const mode of ALL_MODES) {
        const bucket = Array.isArray(groups[mode]) ? groups[mode] : []
        for (const row of bucket) {
          if (row === null || typeof row !== 'object' || typeof row.id !== 'string' || row.id === '') continue
          if (seen.has(row.id)) continue
          seen.add(row.id)
          rows.push({
            id: row.id,
            mode,
            modeText: TITLE_MODE[mode] ?? mode,
            title: typeof row.displayTitle === 'string' && row.displayTitle !== ''
              ? row.displayTitle
              : (typeof row.title === 'string' ? row.title : ''),
            running: row.running === true,
            updatedAt: typeof row.updatedAt === 'number' ? row.updatedAt : 0,
          })
        }
      }
      rows.sort((left, right) => right.updatedAt - left.updatedAt)
      return rows
    }

    /**
     * A readable message from anything thrown by retain/ready.
     * @param {*} reason - the rejection.
     * @returns {string} the text.
     */
    function errorTextOf(reason) {
      if (reason === null || reason === undefined) return 'unknown error'
      if (typeof reason === 'string') return reason
      if (typeof reason.message === 'string' && reason.message !== '') return reason.message
      return String(reason)
    }

    /**
     * The message behind a session face that failed to open, or ''.
     * @param {object|null} face - `binding.session.getSnapshot()`.
     * @returns {string} the error detail, or ''.
     */
    function openErrorOf(face) {
      if (face === null || face === undefined || typeof face !== 'object') return ''
      if (face.openState !== 'error') return ''
      return errorTextOf(face.openError)
    }

    /* ------------------------------------------------------------- styles -- */
    // Inline only, with the same token names the rest of the pane chrome uses:
    // no new palette, no new stylesheet rules.
    const BOX_STYLE = {
      display: 'flex',
      flexDirection: 'column',
      flex: '1 1 auto',
      width: '100%',
      height: '100%',
      minHeight: 0,
      overflow: 'hidden',
      boxSizing: 'border-box',
      gap: '8px',
      padding: '8px 12px',
      fontSize: '13px',
      color: 'var(--pdf-text)',
      background: 'var(--pdf-surface)',
    }
    const HEAD_STYLE = { display: 'flex', flexDirection: 'column', gap: '4px', flex: '0 0 auto' }
    const TITLE_STYLE = { fontSize: '15px', fontWeight: 600, lineHeight: 1.4 }
    const FORM_STYLE = { display: 'flex', flexDirection: 'column', gap: '4px', flex: '0 0 auto' }
    const BAR_STYLE = { display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '8px', minWidth: 0 }
    const LIST_STYLE = {
      listStyle: 'none',
      margin: 0,
      padding: 0,
      flex: '1 1 auto',
      minHeight: 0,
      overflowY: 'auto',
      display: 'flex',
      flexDirection: 'column',
      gap: '8px',
    }
    const ROW_STYLE = {
      whiteSpace: 'pre-wrap',
      wordBreak: 'break-word',
      lineHeight: 1.6,
      border: '1px solid var(--pdf-border)',
      borderRadius: '6px',
      background: 'var(--pdf-bg)',
      padding: '8px 12px',
    }
    const MUTED_STYLE = { color: 'var(--pdf-text-sub)', fontSize: '12px' }
    const ERROR_STYLE = { color: 'var(--pdf-danger)', fontSize: '12px', whiteSpace: 'pre-wrap', wordBreak: 'break-word' }

    /**
     * The chat tab: pick a chapter session, retain it once, render its window.
     * @param {{ bookId: string, code: string, bookTitle: string }} props - the chapter.
     * @returns {import('react').ReactElement} the read-only chat preview.
     */
    function ChatPane(props) {
      useT()
      const list = useSessionList()
      const sessions = useMemo(
        () => chapterSessionOptions(list, props.bookId, props.bookTitle, props.code),
        [list, props.bookId, props.bookTitle, props.code],
      )
      const [pickedId, setPickedId] = useState('')
      const [typedId, setTypedId] = useState('')
      const [pinnedId, setPinnedId] = useState('')
      const [view, setView] = useState(emptyChatView)
      const [face, setFace] = useState(null)
      const [error, setError] = useState('')
      const effectiveId = pinnedId !== '' ? pinnedId : pickedId

      // The newest session is a good default; the user can still pick another
      // or paste an id. Choosing a session retains it, nothing is sent.
      useEffect(() => {
        if (pickedId === '' && sessions.length > 0) setPickedId(sessions[0].id)
      }, [pickedId, sessions])

      useEffect(() => {
        const id = effectiveId
        if (id === '') {
          setView(emptyChatView())
          setFace(null)
          setError('')
          return undefined
        }
        const service = sessionService()
        if (service === null || service === undefined || typeof service.retain !== 'function') {
          setError('sessions.retain is unavailable')
          return undefined
        }
        let reference = null
        try {
          reference = service.retain(id, { source: 'controllerOperation' })
        } catch (reason) {
          setError(errorTextOf(reason))
          return undefined
        }
        let cancelled = false
        let released = false
        let stopEvents = null
        let stopFace = null
        // A retain is released exactly once, whether the effect unmounts or
        // `ready` rejects. `release` itself is idempotent.
        const release = () => {
          if (released) return
          released = true
          for (const stop of [stopEvents, stopFace]) {
            if (typeof stop !== 'function') continue
            try { stop() } catch { /* source already closed */ }
          }
          try { reference.release() } catch { /* already released */ }
        }
        setView(emptyChatView())
        setFace(null)
        setError('')
        reference.ready.then(binding => {
          if (cancelled) return
          if (binding === null || binding === undefined) {
            setError('empty session binding')
            release()
            return
          }
          const paintWindow = () => {
            try {
              setView(chatMessages(binding.eventSource.getSnapshot()))
            } catch (reason) {
              setError(errorTextOf(reason))
            }
          }
          const paintFace = () => {
            try {
              setFace(binding.session.getSnapshot())
            } catch { /* a removed session stops reporting; the window still renders */ }
          }
          // Subscribe before the initial paint: an append between the paint and
          // the subscription would otherwise be invisible until the next one.
          try { stopEvents = binding.eventSource.subscribe(paintWindow) } catch { /* no source */ }
          try { stopFace = binding.session.subscribe(paintFace) } catch { /* no face */ }
          paintWindow()
          paintFace()
        }).catch(reason => {
          if (!cancelled) setError(errorTextOf(reason))
          // `ready` rejecting still owes a release; cleanup may be much later.
          release()
        })
        return () => {
          cancelled = true
          release()
        }
      }, [effectiveId])

      const statusError = openErrorOf(face)
      return h('div', { className: 'md-chat-pane', 'data-readonly': 'true', style: BOX_STYLE },
        h('div', { style: HEAD_STYLE },
          h('strong', { style: TITLE_STYLE }, format('chatTabLabel')),
          h('span', { style: MUTED_STYLE }, format('chatReadonly'))),
        h('div', { style: FORM_STYLE },
          h('label', { style: BAR_STYLE },
            h('span', { style: MUTED_STYLE }, format('chatPickSession')),
            h('select', {
              className: 'md-settings-input',
              'aria-label': format('chatPickSession'),
              value: pickedId,
              style: { flex: '1 1 160px', minWidth: 0 },
              onChange: event => {
                setPickedId(event.target.value)
                setTypedId('')
                setPinnedId('')
              },
            },
              sessions.length === 0 ? h('option', { value: '' }, format('sideSessionsEmpty')) : null,
              sessions.map(row => h('option', { key: row.id, value: row.id },
                `${row.modeText}${row.running ? ` · ${format('running')}` : ''} · ${row.title === '' ? row.id : row.title}`)))),
          h('div', { style: BAR_STYLE },
            h('input', {
              type: 'text',
              className: 'md-settings-input',
              value: typedId,
              placeholder: format('chatSessionId'),
              'aria-label': format('chatSessionId'),
              style: { flex: '1 1 auto', minWidth: 0 },
              onChange: event => setTypedId(event.target.value),
              // Retaining on every keystroke would open and release a session
              // per character; the id is pinned by Enter or the button instead.
              onKeyDown: event => {
                if (event.key !== 'Enter') return
                event.preventDefault()
                setPinnedId(event.currentTarget.value.trim())
              },
            }),
            h('button', {
              type: 'button',
              className: 'md-btn md-btn-small',
              onClick: () => setPinnedId(typedId.trim()),
            }, format('chatLoad')))),
        statusError === '' ? null : h('div', { style: ERROR_STYLE, role: 'status' }, format('chatOpenFailed', { message: statusError })),
        error === '' ? null : h('div', { style: ERROR_STYLE, role: 'status' }, format('chatOpenFailed', { message: error })),
        view.hasMore ? h('div', { style: MUTED_STYLE }, format('chatLoadOlder')) : null,
        h('ul', { style: LIST_STYLE },
          view.messages.length === 0
            ? h('li', { style: MUTED_STYLE }, format('sideSessionsEmpty'))
            : view.messages.map(message => h('li', {
              key: message.key,
              'data-role': message.role,
              style: message.role === 'user'
                ? { ...ROW_STYLE, alignSelf: 'flex-end', maxWidth: '92%', background: 'var(--pdf-bg-sub)' }
                : ROW_STYLE,
            },
              message.text,
              message.streaming === true && message.text !== STREAMING_TEXT
                ? h('span', { style: MUTED_STYLE }, ` ${STREAMING_TEXT}`)
                : null))))
    }

export {
  textOfContent,
  messageTextOf,
  liveTextOf,
  emptyChatView,
  chatMessages,
  chapterSessionOptions,
  ChatPane,
}
