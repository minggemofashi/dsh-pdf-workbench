/**
 * The chat's "choose a conversation" panel: a pane-scoped overlay listing the
 * current book's chapter conversations by chapter and mode.
 *
 * Presentational only. The caller owns the tree (`bookSessionGroups`), the
 * query, the current session id and the optional context-usage lookup; this
 * module renders that state, forwards the three verbs and closes on Escape.
 * It imports neither the locale nor the theme: every visible string arrives in
 * `labels`, and every style is an inline value from the `--pdf-*` token map, so
 * the panel keeps the reader's light/dark scope without a portal.
 *
 * The overlay is `position:absolute; inset:0`; the chat pane root is the
 * positioning context, so the panel paints inside the pane and never over the
 * whole reader. Outside-click closing belongs to the integration (the overlay
 * itself only listens for Escape).
 * @module dsh-pdf-workbench/client/features/chat/session-panel
 */

import { KitButton, KitInput } from '../../shared/kit.js'
import { h, useEffect } from '../../shared/react.js'

    /* ------------------------------------------------------------- styles -- */
    // Inline only, with the same `--pdf-*` names the rest of the chat chrome
    // uses: no new palette, no new stylesheet rule.
    const PANEL_STYLE = {
      position: 'absolute',
      inset: '8px',
      zIndex: 70,
      display: 'flex',
      flexDirection: 'column',
      gap: '10px',
      boxSizing: 'border-box',
      padding: '16px',
      overflow: 'hidden',
      borderRadius: '3px',
      border: '1.5px solid var(--flux-ink)',
      background: 'var(--flux-surface)',
      color: 'var(--flux-ink)',
      boxShadow: '5px 5px 0 var(--flux-blue)',
      fontSize: '13px',
      fontFamily: 'var(--flux-sans)',
    }
    const HEADER_STYLE = {
      display: 'flex',
      alignItems: 'center',
      gap: '10px',
      flex: '0 0 auto',
      minWidth: 0,
      paddingBottom: '9px',
      borderBottom: '1px solid var(--flux-line)',
    }
    const TITLE_STYLE = {
      flex: '1 1 auto',
      minWidth: 0,
      fontSize: '18px',
      fontWeight: 800,
      letterSpacing: '-.02em',
      lineHeight: 1.35,
      whiteSpace: 'nowrap',
      overflow: 'hidden',
      textOverflow: 'ellipsis',
    }
    const SEARCH_STYLE = {
      display: 'flex',
      alignItems: 'center',
      gap: '8px',
      flex: '0 0 auto',
      minWidth: 0,
    }
    const BODY_STYLE = {
      display: 'flex',
      flexDirection: 'column',
      gap: '15px',
      flex: '1 1 auto',
      minHeight: 0,
      overflowY: 'auto',
    }
    const CHAPTER_STYLE = {
      display: 'flex',
      flexDirection: 'column',
      gap: '6px',
      minWidth: 0,
      paddingTop: '2px',
    }
    const CHAPTER_TITLE_STYLE = {
      margin: 0,
      fontSize: '13px',
      fontWeight: 750,
      lineHeight: 1.5,
      color: 'var(--flux-ink)',
    }
    const MODE_STYLE = {
      display: 'flex',
      flexDirection: 'column',
      gap: '4px',
      minWidth: 0,
    }
    const MODE_TITLE_STYLE = {
      margin: 0,
      fontFamily: 'var(--flux-mono)',
      fontSize: '8.5px',
      fontWeight: 700,
      lineHeight: 1.5,
      letterSpacing: '.06em',
      color: 'var(--flux-blue-dark)',
    }
    const ROWS_STYLE = {
      listStyle: 'none',
      margin: 0,
      padding: 0,
      display: 'flex',
      flexDirection: 'column',
      gap: '3px',
    }
    const ITEM_STYLE = {
      margin: 0,
      padding: 0,
      minWidth: 0,
    }
    const ROW_STYLE = {
      display: 'flex',
      flexDirection: 'row',
      alignItems: 'center',
      gap: '8px',
      width: '100%',
      minHeight: '34px',
      boxSizing: 'border-box',
      padding: '4px 8px',
      border: 0,
      borderRadius: '2px',
      color: 'var(--flux-ink-2)',
      font: 'inherit',
      textAlign: 'left',
      cursor: 'pointer',
    }
    const CURRENT_ROW_STYLE = {
      ...ROW_STYLE,
      background: 'var(--flux-blue-wash)',
      color: 'var(--flux-blue-dark)',
    }
    const ROW_NAME_STYLE = {
      flex: '1 1 auto',
      minWidth: 0,
      overflow: 'hidden',
      textOverflow: 'ellipsis',
      whiteSpace: 'nowrap',
      fontSize: '13px',
      lineHeight: 1.5,
    }
    const META_STYLE = {
      flex: '0 0 auto',
      fontSize: '11px',
      lineHeight: 1.5,
      color: 'var(--flux-muted)',
    }
    const DOT_STYLE = {
      flex: '0 0 auto',
      width: '6px',
      height: '6px',
      borderRadius: '50%',
      background: 'var(--flux-blue)',
    }
    const EMPTY_STYLE = {
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
      flex: '1 1 auto',
      padding: '24px',
      color: 'var(--flux-muted)',
      fontSize: '13px',
      textAlign: 'center',
    }

    /**
     * The groups of a `bookSessionGroups` result. Accepting a bare array too
     * keeps the component renderable from a test or a partial caller.
     * @param {{ groups?: Array<object> } | Array<object> | null} groups - the tree.
     * @returns {Array<object>} the chapter groups.
     */
    function groupListOf(groups) {
      if (Array.isArray(groups)) return groups
      if (groups !== null && typeof groups === 'object' && Array.isArray(groups.groups)) return groups.groups
      return []
    }

    /**
     * The visible label of one row: display title, raw title, then session id.
     * @param {object} row - one row from `bookSessionGroups`.
     * @returns {string} the label.
     */
    function rowLabel(row) {
      if (typeof row.displayTitle === 'string' && row.displayTitle !== '') return row.displayTitle
      if (typeof row.title === 'string' && row.title !== '') return row.title
      return typeof row.sessionId === 'string' ? row.sessionId : ''
    }

    /**
     * The mode word of a heading or row: the caller's UI label first, then the
     * title-derived word the data carries, then the mode id.
     * @param {object | null} labels - the caller's label object.
     * @param {string} mode - the mode id.
     * @param {string} fallback - `row.modeText` / `group.modeText`.
     * @returns {string} the word ('' for an unknown, empty mode).
     */
    function modeWordFor(labels, mode, fallback) {
      const modes = labels !== null && typeof labels === 'object' ? labels.modes : null
      if (modes !== null && typeof modes === 'object') {
        const value = modes[mode]
        if (typeof value === 'string' && value !== '') return value
      }
      if (typeof fallback === 'string' && fallback !== '') return fallback
      return typeof mode === 'string' ? mode : ''
    }

    /**
     * The visible context string of one `contextOf` answer.
     * `text` wins; a numeric `percent` is formatted as `42%`; anything else
     * reads as "no context" and the row renders no extra span.
     * @param {*} context - `{ percent, text }` or garbage.
     * @returns {string} the text, or ''.
     */
    function contextTextOf(context) {
      if (context === null || typeof context !== 'object') return ''
      if (typeof context.text === 'string' && context.text !== '') return context.text
      if (typeof context.percent === 'number' && Number.isFinite(context.percent)) return `${Math.round(context.percent)}%`
      return ''
    }

    /**
     * Call the caller's context lookup without letting it break the panel: a
     * usage request may race with a session that just closed.
     * @param {Function | null} contextOf - the lookup.
     * @param {string} sessionId - the row's session.
     * @returns {string} the visible context text, or ''.
     */
    function contextTextFor(contextOf, sessionId) {
      if (contextOf === null || sessionId === '') return ''
      try {
        return contextTextOf(contextOf(sessionId))
      } catch {
        return ''
      }
    }

    /**
     * The chat session panel.
     *
     * Props: `open` (only `true` renders), `groups` (a `bookSessionGroups`
     * result or its `groups` array), `query` (controlled search text),
     * `current` (the highlighted session id), `labels` (`title`, `search`,
     * `close`, `empty`, optional `running` and `modes` mapping), `contextOf`
     * (optional `sessionId → { percent, text } | null`), and the verbs
     * `onQuery(value)`, `onPick(row, chapter)`, `onClose()`. The second
     * `onPick` argument is the chapter group the row was clicked under
     * (`{ code, title }`): a cross-chapter pick needs it to switch the chat
     * before retaining the session. It is additive, so `onPick(row)` still
     * works.
     * @param {object} props - the panel state and verbs.
     * @returns {import('react').ReactElement | null} the panel, or null while closed.
     */
    function ChatSessionPanel(props) {
      const open = props.open === true
      const onClose = typeof props.onClose === 'function' ? props.onClose : null
      // Escape closes; a closed panel listens to nothing. The hook is declared
      // before the early return so the hook order never depends on `open`.
      useEffect(() => {
        if (open !== true) return undefined
        if (typeof window === 'undefined' || typeof window.addEventListener !== 'function') return undefined
        const onKeyDown = event => {
          if (event === null || event === undefined || event.key !== 'Escape') return
          if (onClose !== null) onClose()
        }
        window.addEventListener('keydown', onKeyDown)
        return () => window.removeEventListener('keydown', onKeyDown)
      }, [open, onClose])
      if (!open) return null

      const labels = props.labels !== null && typeof props.labels === 'object' ? props.labels : {}
      const copyOf = name => (typeof labels[name] === 'string' ? labels[name] : '')
      const title = copyOf('title')
      const search = copyOf('search')
      const close = copyOf('close')
      const empty = copyOf('empty')
      const runningLabel = copyOf('running')
      const query = typeof props.query === 'string' ? props.query : ''
      const current = typeof props.current === 'string' ? props.current : ''
      const contextOf = typeof props.contextOf === 'function' ? props.contextOf : null
      const groups = groupListOf(props.groups)
      // Count before rendering: a tree whose chapter rows carry no session
      // still reads as "nothing to choose", not as a header with no body.
      let rowCount = 0
      for (const chapter of groups) {
        if (chapter === null || typeof chapter !== 'object') continue
        const modes = Array.isArray(chapter.modes) ? chapter.modes : []
        for (const modeGroup of modes) {
          if (modeGroup === null || typeof modeGroup !== 'object') continue
          if (Array.isArray(modeGroup.rows)) rowCount += modeGroup.rows.length
        }
      }
      const onQuery = value => {
        if (typeof props.onQuery === 'function') props.onQuery(value)
      }
      const onPick = (row, chapter) => {
        if (typeof props.onPick === 'function') props.onPick(row, chapter)
      }

      const header = h('div', { className: 'md-chat-session-head', style: HEADER_STYLE },
        h('strong', { className: 'md-chat-session-title', style: TITLE_STYLE }, title),
        h(KitButton, {
          type: 'button',
          className: 'md-btn md-btn-small md-btn-ghost',
          title: close === '' ? undefined : close,
          'aria-label': close === '' ? undefined : close,
          onClick: () => { if (onClose !== null) onClose() },
        }, '×')
      )
      const searchRow = h('div', { className: 'md-chat-session-search', style: SEARCH_STYLE },
        h(KitInput, {
          className: 'md-settings-input',
          value: query,
          placeholder: search === '' ? undefined : search,
          'aria-label': search === '' ? undefined : search,
          onChange: onQuery,
        })
      )

      const chapters = groups.map((chapter, chapterIndex) => {
        if (chapter === null || typeof chapter !== 'object') return null
        const modes = Array.isArray(chapter.modes) ? chapter.modes : []
        const code = typeof chapter.code === 'string' ? chapter.code : ''
        const chapterTitle = typeof chapter.title === 'string' && chapter.title !== '' ? chapter.title : code
        // The pick reports the chapter it was made under: a row sitting under
        // another chapter must switch the chat there before retaining it.
        const chapterRef = { code, title: chapterTitle }
        return h('section', {
          key: code === '' ? `chapter-${chapterIndex}` : code,
          className: 'md-chat-session-chapter',
          'data-code': code === '' ? undefined : code,
          style: CHAPTER_STYLE,
        },
          h('h3', { className: 'md-chat-session-chapter-title', style: CHAPTER_TITLE_STYLE }, chapterTitle),
          modes.map((modeGroup, modeIndex) => {
            if (modeGroup === null || typeof modeGroup !== 'object') return null
            const mode = typeof modeGroup.mode === 'string' ? modeGroup.mode : ''
            const rows = Array.isArray(modeGroup.rows) ? modeGroup.rows : []
            if (rows.length === 0) return null
            const modeWord = modeWordFor(labels, mode, modeGroup.modeText)
            return h('section', {
              key: mode === '' ? `mode-${modeIndex}` : mode,
              className: 'md-chat-session-mode',
              'data-mode': mode === '' ? undefined : mode,
              style: MODE_STYLE,
            },
              modeWord === ''
                ? null
                : h('h4', { className: 'md-chat-session-mode-title', style: MODE_TITLE_STYLE }, modeWord),
              h('ul', { className: 'md-chat-session-rows', style: ROWS_STYLE },
                rows.map((row, rowIndex) => {
                  if (row === null || typeof row !== 'object') return null
                  const sessionId = typeof row.sessionId === 'string' ? row.sessionId : ''
                  const isCurrent = sessionId !== '' && sessionId === current
                  const label = rowLabel(row)
                  const rowModeWord = modeWordFor(labels, row.mode, row.modeText)
                  const contextText = contextTextFor(contextOf, sessionId)
                  return h('li', {
                    key: sessionId === '' ? `row-${rowIndex}` : sessionId,
                    className: 'md-chat-session-item',
                    style: ITEM_STYLE,
                  },
                    h('button', {
                      type: 'button',
                      // The menu-row class is the existing list-row idiom: its
                      // `:hover` / `:focus-visible` rule paints `--pdf-bg-sub`,
                      // so a row reacts without a new stylesheet rule. The
                      // inline style below overrides its column gap/padding.
                      className: 'md-chat-session-row md-session-menu-row',
                      'data-session-id': sessionId === '' ? undefined : sessionId,
                      'data-mode': typeof row.mode === 'string' && row.mode !== '' ? row.mode : undefined,
                      'aria-current': isCurrent ? 'true' : undefined,
                      title: label === '' ? undefined : label,
                      onClick: () => onPick(row, chapterRef),
                      style: isCurrent ? CURRENT_ROW_STYLE : ROW_STYLE,
                    },
                      h('span', { className: 'md-chat-session-name', style: ROW_NAME_STYLE }, label),
                      rowModeWord === ''
                        ? null
                        : h('span', { className: 'md-chat-session-mode-text', style: META_STYLE }, rowModeWord),
                      row.running === true
                        ? h('span', {
                          className: 'md-chat-session-dot',
                          'data-running': 'true',
                          ...(runningLabel === ''
                            ? { 'aria-hidden': 'true' }
                            : { role: 'img', 'aria-label': runningLabel, title: runningLabel }),
                          style: DOT_STYLE,
                        })
                        : null,
                      contextText === ''
                        ? null
                        : h('span', { className: 'md-chat-session-context', style: META_STYLE }, contextText)
                    )
                  )
                })
              )
            )
          })
        )
      })

      const body = h('div', { className: 'md-chat-session-body', style: BODY_STYLE },
        rowCount === 0
          ? h('div', { className: 'md-chat-session-empty', role: 'status', style: EMPTY_STYLE }, empty)
          : chapters
      )

      return h('div', {
        className: 'md-chat-session-panel',
        role: 'dialog',
        'aria-label': title === '' ? undefined : title,
        style: PANEL_STYLE,
      }, header, searchRow, body)
    }

export {
  ChatSessionPanel,
}
