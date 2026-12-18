/**
 * The 习题 picker: the note page's exercise circle opens this panel instead of
 * asking the model for the whole group (2026-12-14, T-111).
 *
 * A note page's exercise card carries one circle (the old 「去习题会话生成」
 * press, now 「生成解答」). It used to queue one chat request for the run; the
 * reader now opens this panel first so the reader picks **which** problems the
 * answer should solve. The data comes from the Host:
 *
 *   GET /pdfdesk/exercise-index?book&code&address=…
 *     { ok: true, group: { label, sectionId, stem, addresses },
 *       problems: [{ address, number, page, title, statement, hasSolution }] }
 *
 * and the press hands the chosen addresses back to the reader, which runs the
 * frozen two-step contract:
 *
 *   POST /pdfdesk/exercise-page { action: 'ensure', book, code, address }
 *   → the page skeleton (every statement + a 待生成 placeholder)
 *
 * Nothing here posts: the panel is presentational. The pure half (row shaping,
 * toggling, the select-all list, the two request bodies) is exported and pinned
 * by `test/exercise-picker.test.mjs`; the component owns only the fetch, the
 * selection and the panel.
 *
 * The copy is inline constants, exactly like `ChatAnswerCard` and the chat
 * panel beside it: this is a task sentence, not a UI string, and adding locale
 * keys for it would change the dictionary contract.
 * @module dsh-pdf-workbench/client/features/notes/exercise-picker
 */

import { KitButton } from '../../shared/kit.js'
import { request } from '../../shared/api.js'
import { isBridgeAddress } from '../workspace/address-bridge.js'
import { h, useCallback, useEffect, useState } from '../../shared/react.js'
import { loadKatex, overlayMathNode } from '../reader/overlay.js'
import { normalizeMathDelimiters } from '../../../host/domain/math-delimiters.js'

    /* --------------------------------------------------------------- copy -- */
    // Inline on purpose (see the module doc): the picker is one task sentence,
    // not a translated UI surface.
    /** The panel title's fixed half; the group's own name follows. */
    const PICKER_TITLE = '生成解答'
    /** The title's separator between the fixed half and the group name. */
    const PICKER_TITLE_SEP = ' · '
    /** The group name shown when the index named none. */
    const PICKER_GROUP_FALLBACK = '习题'
    /** The first line while the index is being read. */
    const PICKER_LOADING = '正在读取习题…'
    /** The one line of an index that holds no selectable problem. */
    const PICKER_EMPTY = '这一组还没有可选的题。'
    /** The failure line's prefix; the Host's own message follows it. */
    const PICKER_FAILED = '读取习题失败：'
    /** The grey tag of a problem the page already has a solution for. */
    const PICKER_SOLVED = '已有解答'
    /** The page number prefix of one row (`p.12`). */
    const PICKER_PAGE_PREFIX = 'p.'
    /** The four footer buttons. */
    const PICKER_SELECT_ALL = '全选'
    const PICKER_CLEAR = '清空'
    const PICKER_CANCEL = '取消'
    const PICKER_SUBMIT = '生成解答'
    /** The one line the panel itself can add to a failure it saw no message from. */
    const PICKER_FAILED_UNKNOWN = '未知错误'

    /** How long one statement excerpt may be; longer stems end with an ellipsis. */
    const PICKER_STATEMENT_MAX = 50

    /** The route the index is read from. */
    const PICKER_INDEX_ROUTE = 'exercise-index'

    /** A trimmed string, or '' for anything else. */
    function textOf(value) {
      return typeof value === 'string' ? value.replace(/\s+/gu, ' ').trim() : ''
    }

    /**
     * One problem statement as the excerpt sees it (2026-12-17).
     *
     * The Host's statement is verbatim chapter-source text: it may use either
     * delimiter family (`\(…\)` / `\[…\]`, as the OCR transcriptions do, or
     * `$…$` / `$$…$$`) and hard line breaks. Normalise the LaTeX-style pairs to
     * the renderer's own `$` pair *before* collapsing whitespace, so the split
     * below can treat both alike; collapsing afterwards keeps the one-row
     * excerpt. `normalizeMathDelimiters` is the shared pure helper the chat and
     * Host HTML renderers already use.
     * @param {unknown} value - the raw statement.
     * @returns {string} the normalised, single-line statement, or ''.
     */
    function pickerStatementOf(value) {
      if (typeof value !== 'string') return ''
      return textOf(normalizeMathDelimiters(value.replace(/\r\n?/gu, '\n')))
    }

    /** Whether a value is a plain object. */
    function isRecord(value) {
      return value !== null && typeof value === 'object' && !Array.isArray(value)
    }

    /**
     * The first sentence of a problem statement, cut to one row.
     *
     * The Host hands over the statement as written: it may carry maths in
     * either delimiter family (`\(…\)` / `\[…\]` or `$…$` / `$$…$$`) and hard
     * line breaks. This returns the plain form of the same segments the row
     * renders (formulas re-wrapped as `$…$` / `$$…$$`), so both views agree on
     * where the opening sentence ends and on the 50-character prose ceiling;
     * only a hard cut appends an ellipsis. Markup is not parsed: the excerpt
     * is a plain-string summary for the row, and the full statement stays in
     * `title`.
     * @param {unknown} value - the raw statement.
     * @param {number} [limit] - the prose ceiling; defaults to {@link PICKER_STATEMENT_MAX}.
     * @returns {string} the excerpt with `$…$` / `$$…$$` delimiters, or ''.
     */
    function pickerExcerptOf(value, limit) {
      return pickerExcerptSegments(value, limit).map(segment => {
        if (segment.type !== 'math') return segment.value
        return segment.display ? `$$${segment.value}$$` : `$${segment.value}$`
      }).join('')
    }

    /** One math span inside a normalised statement: `$…$` or `$$…$$`, delimiters included. */
    const PICKER_MATH_SPAN = /(\$\$[\s\S]+?\$\$|\$[^$\n]+?\$)/gu

    /** One sentence-ending mark in prose: CJK always; ASCII only before whitespace or the end. */
    const PICKER_SENTENCE_END = /[。！？；]|[.!?;](?=\s|$)/u

    /**
     * First sentence-ending mark of one prose span, or -1.
     *
     * Math spans never reach this scan, so a TeX `.`/`;` (`\right.`, `0.5`,
     * `O(1);`) cannot end the excerpt. One real character after the span is
     * included so `(?=\s|$)` sees what actually follows a punctuation at the
     * span's edge: `结论.$$x$$` keeps the formula (`$` follows), while a mark
     * at the end of the statement still ends it.
     * @param {string} text - the normalised single-line statement.
     * @param {number} start - first index of the text span.
     * @param {number} end - index just past the text span.
     * @returns {number} the mark's index in `text`, or -1.
     */
    function pickerSentenceEndIn(text, start, end) {
      const probe = text.slice(start, Math.min(end + 1, text.length))
      const found = probe.search(PICKER_SENTENCE_END)
      return found < 0 || found >= end - start ? -1 : start + found
    }

    /**
     * The same excerpt as renderable segments: plain text and formulas
     * (2026-12-14, T-115; math-aware sentence cut 2026-12-17).
     *
     * The row used to print the raw `$…$` source, and a hard cut could land
     * inside a formula and leave half a `\sum`. It also printed `\(…\)` and
     * `\[…\]` as text because only the dollar pair was recognised. The
     * statement is now normalised by {@link pickerStatementOf}, then the
     * first-sentence cut searches **prose only**: a TeX `.`/`;` inside a
     * formula (`\right.`, `0.`, `O(1);`) can no longer split it. Every formula
     * stays whole — the character ceiling only counts the prose — and is
     * reported as its own segment, so the panel can hand it to KaTeX. A formula
     * the ceiling never reaches is dropped whole, exactly like prose.
     * @param {unknown} value - the raw statement.
     * @param {number} [limit] - the prose ceiling; defaults to {@link PICKER_STATEMENT_MAX}.
     * @returns {Array<{ type: 'text' | 'math', value: string, display: boolean }>} the segments, in reading order.
     */
    function pickerExcerptSegments(value, limit) {
      const text = pickerStatementOf(value)
      if (text === '') return []
      const max = typeof limit === 'number' && limit > 0 ? Math.floor(limit) : PICKER_STATEMENT_MAX
      /** @type {Array<{ type: 'text' | 'math', value: string, display: boolean }>} */
      const segments = []
      let used = 0
      let truncated = false
      let sentenceDone = false

      // Split into prose and formula spans, keeping each span's offset in
      // `text` so the sentence scan below can look at the real next character.
      const spans = []
      let cursor = 0
      for (const match of text.matchAll(PICKER_MATH_SPAN)) {
        const at = match.index
        if (at > cursor) spans.push({ math: false, start: cursor, value: text.slice(cursor, at) })
        spans.push({ math: true, start: at, value: match[0] })
        cursor = at + match[0].length
      }
      if (cursor < text.length) spans.push({ math: false, start: cursor, value: text.slice(cursor) })

      for (const span of spans) {
        if (truncated || sentenceDone) break
        const part = span.value
        if (part === '') continue
        const display = span.math && part.length >= 4 && part.startsWith('$$') && part.endsWith('$$')
        const inline = span.math && !display && part.length >= 2 && part.startsWith('$') && part.endsWith('$')
        if (display || inline) {
          const latex = display ? part.slice(2, -2).trim() : part.slice(1, -1).trim()
          if (latex === '') continue
          segments.push({ type: 'math', value: latex, display })
          continue
        }
        // Prose only: a mark inside a math span can never reach this branch.
        const boundary = span.math
          ? -1
          : pickerSentenceEndIn(text, span.start, span.start + part.length)
        const prose = boundary < 0 ? part : part.slice(0, boundary - span.start + 1)
        const chars = Array.from(prose)
        const room = max - used
        if (room <= 0) {
          truncated = true
          continue
        }
        const taken = chars.length > room ? chars.slice(0, room).join('') : prose
        if (taken !== '') segments.push({ type: 'text', value: taken, display: false })
        used += Array.from(taken).length
        if (taken !== prose) {
          truncated = true
          continue
        }
        if (boundary >= 0) sentenceDone = true
      }
      if (truncated) segments.push({ type: 'text', value: '…', display: false })
      return segments
    }

    /**
     * The page number of one problem, or 0.
     * @param {unknown} value - the Host's page (a number, or a numeric string).
     * @returns {number} the 1-based chapter page, or 0 when it names none.
     */
    function pickerPageOf(value) {
      const page = typeof value === 'number' ? value : Number(textOf(value))
      return Number.isInteger(page) && page > 0 ? page : 0
    }

    /**
     * One index payload as the panel's own rows.
     *
     * The Host's shape is `group` + `problems`; the tolerant aliases exist
     * because an older page may answer with the artifact listing's own
     * `exercises` list (one `{ stem, label, addresses }` per produced page is a
     * different shape entirely and is never taken). A problem without a usable
     * P4 address cannot be solved by address, so it is dropped instead of
     * painted as a row that would post nothing.
     * @param {unknown} indexPayload - the `exercise-index` answer.
     * @returns {{ label: string, rows: Array<{ address: string, number: string, page: number, statement: string, segments: Array<{ type: 'text' | 'math', value: string, display: boolean }>, title: string, solved: boolean }> }} the panel's group name and rows, in book order.
     */
    function pickerRowsOf(indexPayload) {
      const payload = /** @type {{ group?: unknown, problems?: unknown, exercises?: unknown, label?: unknown }} */ (
        isRecord(indexPayload) ? indexPayload : {})
      const group = /** @type {{ label?: unknown }} */ (isRecord(payload.group) ? payload.group : {})
      const label = textOf(group.label) || textOf(payload.label)
      const problems = Array.isArray(payload.problems)
        ? payload.problems
        : (Array.isArray(payload.exercises) ? payload.exercises : [])
      const rows = []
      for (const item of problems) {
        if (!isRecord(item)) continue
        // The field list is the route's own answer shape; the aliases are only
        // read, never written back.
        const problem = /** @type {{ address?: unknown, number?: unknown, page?: unknown, title?: unknown, statement?: unknown, hasSolution?: unknown, has_solution?: unknown, solved?: unknown }} */ (item)
        const address = textOf(problem.address)
        if (address === '' || !isBridgeAddress(address)) continue
        const statement = textOf(problem.statement) || textOf(problem.title)
        rows.push({
          address,
          number: textOf(problem.number) || String(rows.length + 1),
          page: pickerPageOf(problem.page),
          statement: pickerExcerptOf(statement),
          // 2026-12-14 (T-115): the same excerpt as segments, so the row can
          // typeset its formulas instead of printing `$…$` source.
          segments: pickerExcerptSegments(statement),
          title: statement,
          solved: problem.hasSolution === true || problem.has_solution === true || problem.solved === true,
        })
      }
      return { label, rows }
    }

    /**
     * Whether one row can be picked: it must name an address and owe no answer.
     * @param {{ address?: unknown, solved?: unknown } | null} row - one row.
     * @returns {boolean} true when the row is selectable.
     */
    function pickerSelectable(row) {
      if (row === null || typeof row !== 'object') return false
      if (row.solved === true) return false
      return typeof row.address === 'string' && row.address !== ''
    }

    /**
     * The selection with one address toggled. Pure; the caller re-renders.
     * An unusable address leaves the same array, so a paint cannot churn.
     * @param {ReadonlyArray<string>} selected - the current selection.
     * @param {unknown} address - the row's address.
     * @returns {string[]} the next selection (picked rows appended at the end).
     */
    function pickerToggle(selected, address) {
      const list = Array.isArray(selected) ? selected : []
      const wanted = textOf(address)
      if (wanted === '') return list
      return list.includes(wanted) ? list.filter(item => item !== wanted) : [...list, wanted]
    }

    /**
     * Every selectable row's address, in book order.
     * @param {ReadonlyArray<object>} rows - the panel's rows.
     * @returns {string[]} the addresses 全选 picks.
     */
    function pickerAllRows(rows) {
      const list = Array.isArray(rows) ? rows : []
      return list.filter(row => pickerSelectable(row)).map(row => row.address)
    }

    /**
     * The picked addresses in the panel's own order, so a request lists the
     * problems as the book does however the reader clicked them.
     * @param {ReadonlyArray<object>} rows - the panel's rows.
     * @param {ReadonlyArray<string>} selected - the current selection.
     * @returns {string[]} the picked addresses, in row order.
     */
    function pickerOrdered(rows, selected) {
      const list = Array.isArray(rows) ? rows : []
      const wanted = new Set(Array.isArray(selected) ? selected : [])
      return list.filter(row => pickerSelectable(row) && wanted.has(row.address)).map(row => row.address)
    }

    /**
     * The URL query one group's index is read with.
     * @param {unknown} bookId - the book id.
     * @param {unknown} code - the chapter code.
     * @param {unknown} address - the group's P4 address (its first problem).
     * @returns {string} the route suffix under `/pdfdesk/`.
     */
    function exerciseIndexQuery(bookId, code, address) {
      return `${PICKER_INDEX_ROUTE}?book=${encodeURIComponent(textOf(bookId))}`
        + `&code=${encodeURIComponent(textOf(code))}`
        + `&address=${encodeURIComponent(textOf(address))}`
    }

    /**
     * The body of the frozen `ensure` write: the whole page skeleton, every
     * problem's statement and one 待生成 placeholder. The picked addresses are
     * deliberately absent — the page is built for the whole group, and the
     * selection only scopes the chat request.
     * @param {unknown} bookId - the book id.
     * @param {unknown} code - the chapter code.
     * @param {unknown} address - the group's P4 address.
     * @returns {{ action: string, book: string, code: string, address: string }} the POST body.
     */
    function pickerSubmitBody(bookId, code, address) {
      return {
        action: 'ensure',
        book: textOf(bookId),
        code: textOf(code),
        address: textOf(address),
      }
    }

    /**
     * The chat act one press queues: the picked problems, in book order, and the
     * group's own name. It is the same act shape the page's circle used, with
     * the new action (`exercise-solve`) and only the picked addresses.
     * @param {unknown} bookId - the book id.
     * @param {unknown} code - the chapter code.
     * @param {unknown} address - the group's P4 address.
     * @param {unknown} label - the group's name (`习题一`).
     * @param {ReadonlyArray<string>} selected - the picked addresses.
     * @param {unknown} [stem] - the product stem the `ensure` response named; carried as `link` so the solved answer's bubble can show the existing HTML product row.
     * @param {ReadonlyArray<string>} [group] - every address of the group, in book order; optional and additive (2026-12-16), so the solving prompt can ask for star-map metadata for all questions while solving only the picked subset.
     * @returns {{ action: string, address: string, exercises: string, text: string, bookId: string, code: string, link: string, group?: string }} the act to park in the chat queue.
     */
    function pickerActBody(bookId, code, address, label, selected, stem, group) {
      const list = []
      for (const item of Array.isArray(selected) ? selected : []) {
        const value = textOf(item)
        if (value === '' || !isBridgeAddress(value) || list.includes(value)) continue
        list.push(value)
      }
      const act = {
        action: 'exercise-solve',
        address: textOf(address),
        exercises: list.join(','),
        text: textOf(label),
        bookId: textOf(bookId),
        code: textOf(code),
        link: textOf(stem),
      }
      // Additive: keep the old six-key shape when no group list is supplied
      // (existing callers and their pinned tests).
      if (Array.isArray(group)) {
        const members = []
        for (const item of group) {
          const value = textOf(item)
          if (value === '' || !isBridgeAddress(value) || members.includes(value)) continue
          members.push(value)
          if (members.length >= 60) break
        }
        act.group = members.join(',')
      }
      return act
    }

    /* ------------------------------------------------------------- styles -- */
    // The panel is the existing `.md-env-dialog` shell inside the existing
    // `.md-env-backdrop` scrim; the inline values only add what the requested
    // 12px/1px/one-shadow look needs, all from the `--pdf-*` token map. No new
    // class and no new stylesheet rule.
    const PANEL_STYLE = {
      width: 'min(460px, 100%)',
      maxHeight: 'min(72vh, 560px)',
      gap: '8px',
      padding: '16px',
      border: '1px solid var(--pdf-border, var(--dsw-alias-border-l2))',
      borderRadius: '12px',
      background: 'var(--pdf-bg, var(--dsw-alias-bg-base))',
      color: 'var(--pdf-text, var(--dsw-alias-label-primary))',
      boxShadow: 'var(--pdf-shadow, var(--dsw-elevation-soft))',
      fontSize: '13px',
    }
    const HEADER_STYLE = {
      display: 'flex',
      alignItems: 'center',
      gap: '8px',
      flex: '0 0 auto',
      minWidth: 0,
    }
    const TITLE_STYLE = {
      flex: '1 1 auto',
      minWidth: 0,
      margin: 0,
      fontSize: '15px',
      fontWeight: 600,
      lineHeight: 1.4,
      whiteSpace: 'nowrap',
      overflow: 'hidden',
      textOverflow: 'ellipsis',
    }
    const LIST_STYLE = {
      display: 'flex',
      flexDirection: 'column',
      gap: '2px',
      flex: '1 1 auto',
      minHeight: 0,
      margin: 0,
      padding: 0,
      listStyle: 'none',
      overflowY: 'auto',
    }
    const ROW_STYLE = {
      display: 'flex',
      flexDirection: 'row',
      alignItems: 'baseline',
      gap: '8px',
      width: '100%',
      padding: '6px 8px',
      textAlign: 'left',
      cursor: 'pointer',
    }
    const ROW_SOLVED_STYLE = {
      ...ROW_STYLE,
      color: 'var(--pdf-text-sub, var(--dsw-alias-label-secondary))',
      cursor: 'default',
    }
    const MARK_STYLE = {
      flex: '0 0 auto',
      width: '12px',
      fontSize: '12px',
      lineHeight: 1.5,
      color: 'var(--pdf-accent, var(--dsw-static-blue-600))',
      textAlign: 'center',
    }
    const NUMBER_STYLE = {
      flex: '0 0 auto',
      fontSize: '12px',
      fontVariantNumeric: 'tabular-nums',
      color: 'var(--pdf-text-sub, var(--dsw-alias-label-secondary))',
    }
    const STATEMENT_STYLE = {
      flex: '1 1 auto',
      minWidth: 0,
      overflow: 'hidden',
      textOverflow: 'ellipsis',
      whiteSpace: 'nowrap',
    }
    const META_STYLE = {
      flex: '0 0 auto',
      fontSize: '12px',
      color: 'var(--pdf-text-sub, var(--dsw-alias-label-secondary))',
      fontVariantNumeric: 'tabular-nums',
    }
    const NOTICE_STYLE = {
      margin: 0,
      padding: '8px 0',
      fontSize: '12px',
      lineHeight: 1.6,
      color: 'var(--pdf-text-sub, var(--dsw-alias-label-secondary))',
    }
    const FOOTER_STYLE = {
      display: 'flex',
      alignItems: 'center',
      gap: '8px',
      flex: '0 0 auto',
      paddingTop: '8px',
      borderTop: '1px solid var(--pdf-border, var(--dsw-alias-border-l2))',
    }
    const FOOTER_SPACER_STYLE = { flex: '1 1 auto', minWidth: 0 }

    /**
     * The 习题 picker panel.
     *
     * One mount per press: the press names the group by its P4 address, the
     * panel reads that group's index, and the reader's `onSubmit` owns the
     * ensure write and the chat turn. `onClose` is called by 取消, Escape and a
     * press on the scrim; a successful submit closes through the reader (it
     * calls `onClose` itself once the write landed), so the panel never closes
     * on a failed ensure.
     * @param {{ bookId: string, code: string, address: string, onClose?: Function, onSubmit?: Function }} props - the group and the two verbs.
     * @returns {import('react').ReactElement | null} the panel, or null while closed.
     */
    function ExercisePicker(props) {
      const bookId = typeof props.bookId === 'string' ? props.bookId : ''
      const code = typeof props.code === 'string' ? props.code : ''
      const address = typeof props.address === 'string' ? props.address : ''
      const onClose = typeof props.onClose === 'function' ? props.onClose : null
      const onSubmit = typeof props.onSubmit === 'function' ? props.onSubmit : null
      const [index, setIndex] = useState(null)
      const [failure, setFailure] = useState('')
      const [selected, setSelected] = useState([])
      const [busy, setBusy] = useState(false)
      // 2026-12-14 (T-115): the row excerpt typesets its `$…$` formulas with the
      // reader's own vendored KaTeX. Until it lands (or if it fails) the segment
      // renders as its source text, so the row is never blank.
      const [katex, setKatex] = useState(null)
      useEffect(() => {
        let alive = true
        void loadKatex().then(loaded => {
          if (alive) setKatex(loaded ?? null)
        }).catch(() => {})
        return () => { alive = false }
      }, [])
      const onEscape = useCallback(event => {
        if (event === null || event === undefined || event.key !== 'Escape') return
        if (onClose !== null) onClose()
      }, [onClose])
      // The index is one read per mount. A refused read is a line, never a dead
      // panel: the reader can close it and press the circle again.
      useEffect(() => {
        if (bookId === '' || code === '' || address === '') return undefined
        let alive = true
        setIndex(null)
        setFailure('')
        setSelected([])
        void request('GET', exerciseIndexQuery(bookId, code, address)).then(payload => {
          if (!alive) return
          setIndex(pickerRowsOf(payload))
        }).catch(reason => {
          if (!alive) return
          const message = reason !== null && reason !== undefined && typeof reason.message === 'string'
            ? reason.message
            : PICKER_FAILED_UNKNOWN
          setFailure(message)
        })
        return () => { alive = false }
      }, [bookId, code, address])
      useEffect(() => {
        if (typeof window === 'undefined' || typeof window.addEventListener !== 'function') return undefined
        window.addEventListener('keydown', onEscape)
        return () => window.removeEventListener('keydown', onEscape)
      }, [onEscape])
      const rows = index === null ? [] : index.rows
      const groupLabel = index === null || index.label === '' ? PICKER_GROUP_FALLBACK : index.label
      const title = `${PICKER_TITLE}${PICKER_TITLE_SEP}${groupLabel}`
      const picked = pickerOrdered(rows, selected)
      const toggle = row => {
        if (!pickerSelectable(row)) return
        setSelected(previous => pickerToggle(previous, row.address))
      }
      const submit = () => {
        if (busy || onSubmit === null || picked.length === 0) return
        setBusy(true)
        // The reader's onSubmit may be async (it posts the ensure write); the
        // panel stays busy until it settles, and a failure leaves it open.
        Promise.resolve(onSubmit(picked, groupLabel)).finally(() => setBusy(false))
      }
      const body = index === null && failure === ''
        ? h('p', { style: NOTICE_STYLE, role: 'status' }, PICKER_LOADING)
        : failure !== ''
          ? h('p', { style: NOTICE_STYLE, role: 'status' }, `${PICKER_FAILED}${failure}`)
          : rows.length === 0
            ? h('p', { style: NOTICE_STYLE, role: 'status' }, PICKER_EMPTY)
            : h('ul', { style: LIST_STYLE },
              rows.map(row => {
                const selectable = pickerSelectable(row)
                const isPicked = selectable && picked.includes(row.address)
                return h('li', { key: row.address },
                  h('button', {
                    type: 'button',
                    className: 'md-session-menu-row',
                    'data-address': row.address,
                    'data-solved': row.solved ? 'true' : 'false',
                    'aria-pressed': isPicked ? 'true' : 'false',
                    disabled: !selectable,
                    title: row.title === '' ? undefined : row.title,
                    style: selectable ? ROW_STYLE : ROW_SOLVED_STYLE,
                    onClick: () => toggle(row),
                  },
                    h('span', { style: MARK_STYLE, 'aria-hidden': 'true' }, isPicked ? '✓' : ''),
                    h('span', { style: NUMBER_STYLE }, row.number),
                    h('span', { style: STATEMENT_STYLE },
                      ...(Array.isArray(row.segments) && row.segments.length > 0
                        ? row.segments.map((segment, at) => (segment.type === 'math'
                          // Always inline: the row is one line, so a `$$…$$` in the
                          // excerpt is typeset flat instead of breaking the list.
                          ? overlayMathNode(katex, segment.value, false, `m${row.address}:${at}`)
                          : segment.value))
                        : [row.statement])),
                    row.page === 0 ? null : h('span', { style: META_STYLE }, `${PICKER_PAGE_PREFIX}${row.page}`),
                    row.solved ? h('span', { style: META_STYLE }, PICKER_SOLVED) : null
                  ))
              }))
      return h('div', {
        className: 'md-env-backdrop',
        role: 'presentation',
        onClick: event => {
          if (event.target !== event.currentTarget) return
          if (onClose !== null) onClose()
        },
      },
        h('div', {
          className: 'md-env-dialog',
          role: 'dialog',
          'aria-modal': 'true',
          'aria-label': title,
          'data-exercise-picker': address,
          style: PANEL_STYLE,
        },
          h('div', { style: HEADER_STYLE },
            h('h3', { style: TITLE_STYLE }, title),
            // The panel's own × is the same 取消 verb; one close per surface.
            h(KitButton, {
              type: 'button',
              className: 'md-btn md-btn-small md-btn-ghost',
              'aria-label': PICKER_CANCEL,
              title: PICKER_CANCEL,
              onClick: () => { if (onClose !== null) onClose() },
            }, '×')),
          body,
          h('div', { style: FOOTER_STYLE },
            h(KitButton, {
              type: 'button',
              className: 'md-btn md-btn-small md-btn-ghost',
              disabled: busy || rows.length === 0,
              onClick: () => setSelected(pickerAllRows(rows)),
            }, PICKER_SELECT_ALL),
            h(KitButton, {
              type: 'button',
              className: 'md-btn md-btn-small md-btn-ghost',
              disabled: busy || picked.length === 0,
              onClick: () => setSelected([]),
            }, PICKER_CLEAR),
            h('span', { style: FOOTER_SPACER_STYLE }),
            h(KitButton, {
              type: 'button',
              className: 'md-btn md-btn-small md-btn-ghost',
              onClick: () => { if (onClose !== null) onClose() },
            }, PICKER_CANCEL),
            h(KitButton, {
              type: 'button',
              className: 'md-btn md-btn-small md-btn-primary',
              disabled: busy || picked.length === 0,
              onClick: submit,
            }, PICKER_SUBMIT))))
    }

export {
  ExercisePicker,
  PICKER_EMPTY,
  PICKER_FAILED,
  PICKER_LOADING,
  PICKER_SOLVED,
  PICKER_STATEMENT_MAX,
  PICKER_TITLE,
  exerciseIndexQuery,
  pickerActBody,
  pickerAllRows,
  pickerExcerptOf,
  pickerExcerptSegments,
  pickerOrdered,
  pickerPageOf,
  pickerRowsOf,
  pickerSelectable,
  pickerSubmitBody,
  pickerToggle,
}
