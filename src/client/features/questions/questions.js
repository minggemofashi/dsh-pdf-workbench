/**
 * Chapter questions: the list panel and the marks pinned on the page.
 *
 * A question is a page box plus a note; both surfaces read the same list from
 * `/pdfdesk/questions` and the marks subscribe to the shared view so they land
 * on the page the reader is actually showing.
 * @module dsh-pdf-workbench/client/features/questions/questions
 */

import { request } from '../../shared/api.js'
import { KitButton, KitInput } from '../../shared/kit.js'
import { formatTime } from '../../shared/format.js'
import { format } from '../../shared/locale.js'
import { h, useEffect, useRef, useState } from '../../shared/react.js'
import { readView, subscribeView, syncView, viewLink } from '../../shared/viewer-bus.js'
import { createPortal } from 'react-dom'
import { FallbackMenu } from '../reader/chrome.js'

    /** Size below which a question drag is a click, not a mark (in page pixels). */
    const QUESTION_MIN_W = 24

    const QUESTION_MIN_H = 16

    /**
     * The rect between two page points, clamped into the page.
     * @param {[number, number]} from - drag start, page fractions.
     * @param {[number, number]} to - drag end, page fractions.
     * @returns {{ x: number, y: number, w: number, h: number }} the rect.
     */
    function questionRect(from, to) {
      const clamp = value => Math.min(1, Math.max(0, Number(value) || 0))
      const x0 = clamp(from[0])
      const y0 = clamp(from[1])
      const x1 = clamp(to[0])
      const y1 = clamp(to[1])
      return {
        x: Math.min(x0, x1),
        y: Math.min(y0, y1),
        w: Math.abs(x1 - x0),
        h: Math.abs(y1 - y0),
      }
    }

    /**
     * Order question marks by their number (then by creation), so the list and
     * the jump menu read like the chapter does.
     * @param {object[]} list - the marks.
     * @returns {object[]} a sorted copy.
     */
    function sortQuestions(list) {
      const numberOf = question => {
        const match = /疑问\s*(\d+)/.exec(String(question === null || question === undefined ? '' : question.name ?? ''))
        return match === null ? Number.MAX_SAFE_INTEGER : Number(match[1])
      }
      return [...(Array.isArray(list) ? list : [])].sort((a, b) => {
        const diff = numberOf(a) - numberOf(b)
        return diff !== 0 ? diff : (Number(a.createdAt) || 0) - (Number(b.createdAt) || 0)
      })
    }

    /**
     * Read one chapter's question marks.
     * @param {string} bookId - book id.
     * @param {string} code - chapter code.
     * @returns {Promise<{ next: number, questions: object[] }>} the marks and the next default number.
     */
    async function loadChapterQuestions(bookId, code) {
      const payload = await request('GET', `questions?book=${encodeURIComponent(bookId)}&code=${encodeURIComponent(code)}`)
      const next = Number(payload !== null && payload !== undefined ? payload.next : NaN)
      return {
        next: Number.isFinite(next) && next > 0 ? Math.round(next) : 1,
        questions: sortQuestions(payload !== null && payload !== undefined && Array.isArray(payload.questions) ? payload.questions : []),
      }
    }

    /**
     * The three session groups, their per-group New and Import buttons, and the
     * inline rename/unlink actions on each row inside one chapter.
     * @param {{ chapter: object, groups: object | undefined, creatingMode: string, loaded: boolean, available: boolean, error: string, errorSession: string | null, renaming: object | null, onNewSession: Function, onOpenSession: Function, onRetryRename: Function, onImport: Function, onUnlink: Function, onStartRename: Function, onRenameInput: Function, onCommitRename: Function, onCancelRename: Function }} props - chapter and session state.
     * @returns {import('react').ReactElement} the block.
     */
    /**
     * One chapter's question marks, as a list beside the conversation groups.
     * It reads the marks itself and follows edits made in either PDF pane; a
     * row only jumps to the page, it never opens a conversation.
     * @param {{ bookId: string, code: string, onOpen: Function }} props - the chapter and the jump handler.
     * @returns {import('react').ReactElement} the group body.
     */
    function ChapterQuestions(props) {
      const [items, setItems] = useState([])
      const [loaded, setLoaded] = useState(false)
      const [revision, setRevision] = useState(0)
      const seenRev = useRef(0)
      useEffect(() => {
        let cancelled = false
        void loadChapterQuestions(props.bookId, props.code).then(payload => {
          if (cancelled) return
          setItems(payload.questions)
          setLoaded(true)
        }).catch(() => {
          if (!cancelled) setLoaded(true)
        })
        return () => { cancelled = true }
      }, [props.bookId, props.code, revision])
      useEffect(() => {
        seenRev.current = Number(readView(props.bookId, props.code).questionRev) || 0
        return subscribeView(props.bookId, props.code, state => {
          const next = Number(state.questionRev) || 0
          if (next <= seenRev.current) return
          seenRev.current = next
          setRevision(value => value + 1)
        })
      }, [props.bookId, props.code])
      if (!loaded) return h('p', { className: 'md-session-state' }, format('loading'))
      if (items.length === 0) return h('p', { className: 'md-session-state' }, format('questionsEmpty'))
      return h('ul', { className: 'md-session-list md-question-list' },
        items.map(question => h('li', { key: question.id, className: 'md-session-row' },
          h(KitButton, {
            type: 'button',
            className: 'md-session',
            title: format('questionListHint'),
            'aria-label': `${format('questionOpen')}：${question.name}`,
            onClick: () => props.onOpen(question),
          }, h('span', { className: 'md-session-name' }, question.name))
        )))
    }

    /**
     * Move or resize one question rect by a page-fraction delta. The result stays
     * inside the page, and a corner drag never flips the rect.
     * @param {{ x: number, y: number, w: number, h: number }} rect - the rect before the drag.
     * @param {'move'|'nw'|'ne'|'sw'|'se'} mode - what is being dragged.
     * @param {number} dx - horizontal delta in page fractions.
     * @param {number} dy - vertical delta in page fractions.
     * @returns {{ x: number, y: number, w: number, h: number }} the new rect.
     */
    function resizeQuestionRect(rect, mode, dx, dy) {
      const clamp = (value, min, max) => Math.min(max, Math.max(min, value))
      const MIN = 0.01
      let x = Number(rect.x) || 0
      let y = Number(rect.y) || 0
      let w = Number(rect.w) || MIN
      let h = Number(rect.h) || MIN
      if (mode === 'move') {
        return { x: clamp(x + dx, 0, 1 - w), y: clamp(y + dy, 0, 1 - h), w, h }
      }
      const right = x + w
      const bottom = y + h
      if (mode.includes('w')) {
        x = clamp(x + dx, 0, right - MIN)
        w = right - x
      }
      if (mode.includes('e')) w = clamp(w + dx, MIN, 1 - x)
      if (mode.includes('n')) {
        y = clamp(y + dy, 0, bottom - MIN)
        h = bottom - y
      }
      if (mode.includes('s')) h = clamp(h + dy, MIN, 1 - y)
      return { x, y, w, h }
    }

    /**
     * The name a mark shows and puts into its chat bubble. A mark normally
     * carries `疑问 N`; a missing name still has to give the bubble a label, so
     * the page-local ordinal is the fallback.
     * @param {object} question - the mark.
     * @param {number} index - its position in the page's list.
     * @returns {string} the label.
     */
    function questionLabelOf(question, index) {
      const name = String(question === null || question === undefined ? '' : question.name ?? '').trim()
      return name === '' ? `疑问 ${index + 1}` : name
    }

    /**
     * Question marks on one page: a thin border per mark, its name on hover, the
     * drag / resize / rename gestures, and the right-click menu (加入聊天 /
     * 删除). The layer only takes pointer events while a mark tool is picked, so
     * drawing behind it stays possible.
     * @param {{ questions: object[], active: boolean, create: boolean, reading?: boolean, readonly?: boolean, flash: string, onCreate: Function, onCommit: Function, onDelete: Function, onRename: Function, onAsk?: Function }} props - marks and handlers.
     * @returns {import('react').ReactElement} the layer.
     */
    function QuestionMarks(props) {
      const layer = useRef(null)
      const [draft, setDraft] = useState(null)
      const [drag, setDrag] = useState(null)
      const [editing, setEditing] = useState(null)
      const [menu, setMenu] = useState(null)
      const readonly = props.readonly === true
      const active = props.active === true && !readonly
      const create = props.create === true && !readonly
      // No tool picked: the page is a reading surface, so a mark may take the
      // pointer itself and a double-click on the box renames it. With a tool
      // picked the capture layer sits above, so drawing across a mark still wins.
      const reading = props.reading === true && !readonly
      /**
       * Whether a pointer landed on a part of the mark that owns its gestures.
       * @param {Element | null} target - the event target.
       * @param {string} selector - the part's selector.
       * @returns {boolean} true when the part (or a descendant) was hit.
       */
      const insideOf = (target, selector) => target !== null && target !== undefined
        && typeof target.closest === 'function' && target.closest(selector) !== null
      const pointOf = event => {
        const node = layer.current
        if (node === null) return null
        const rect = node.getBoundingClientRect()
        if (rect.width <= 0 || rect.height <= 0) return null
        return {
          point: [
            Math.min(1, Math.max(0, (event.clientX - rect.left) / rect.width)),
            Math.min(1, Math.max(0, (event.clientY - rect.top) / rect.height)),
          ],
          width: rect.width,
          height: rect.height,
        }
      }
      const beginCreate = event => {
        if (!active || !create || event.button !== 0) return
        if (event.target !== layer.current) return
        const at = pointOf(event)
        if (at === null) return
        event.preventDefault()
        setEditing(null)
        setDraft({ from: at.point, to: at.point })
        try { event.currentTarget.setPointerCapture(event.pointerId) } catch { /* capture is a nicety */ }
      }
      const moveCreate = event => {
        if (draft === null) return
        const at = pointOf(event)
        if (at === null) return
        event.preventDefault()
        setDraft(current => (current === null ? null : { ...current, to: at.point }))
      }
      const endCreate = event => {
        if (draft === null) return
        const at = pointOf(event)
        const to = at === null ? draft.to : at.point
        const rect = questionRect(draft.from, to)
        const width = at === null ? 0 : at.width
        const height = at === null ? 0 : at.height
        setDraft(null)
        // A click (or a tiny drag) is not a mark: the user must drag an area.
        if (rect.w * width < QUESTION_MIN_W || rect.h * height < QUESTION_MIN_H) return
        props.onCreate(rect)
      }
      const beginDrag = (event, question, mode) => {
        if (!active || event.button !== 0) return
        // The field and the name are not drag handles: a press in the field must
        // focus it, and a press on the name must leave the double-click that
        // renames it alone. Capturing the pointer here retargets the click to
        // the mark, so the label never sees the gesture.
        if (insideOf(event.target, '.md-question-input') || insideOf(event.target, '.md-question-name')) return
        event.preventDefault()
        event.stopPropagation()
        const at = pointOf(event)
        if (at === null) return
        setEditing(null)
        setDrag({ id: question.id, mode, start: at.point, origin: { ...question.rect }, delta: [0, 0] })
        try { event.currentTarget.setPointerCapture(event.pointerId) } catch { /* capture is a nicety */ }
      }
      const moveDrag = event => {
        if (drag === null) return
        const at = pointOf(event)
        if (at === null) return
        event.preventDefault()
        const delta = [at.point[0] - drag.start[0], at.point[1] - drag.start[1]]
        setDrag(current => (current === null ? null : { ...current, delta }))
      }
      const endDrag = () => {
        if (drag === null) return
        const rect = resizeQuestionRect(drag.origin, drag.mode, drag.delta[0], drag.delta[1])
        setDrag(null)
        // A press that did not move the mark is not an edit: it must not spend
        // an undo step either.
        if (drag.delta[0] === 0 && drag.delta[1] === 0) return
        props.onCommit(drag.id, rect)
      }
      const commitRename = () => {
        const current = editing
        if (current === null) return
        setEditing(null)
        const name = String(current.value).trim()
        if (name === '') return
        // Closing the field without changing the name is not an edit.
        const target = Array.isArray(props.questions) ? props.questions.find(item => item.id === current.id) : undefined
        if (target !== undefined && String(target.name).trim() === name) return
        props.onRename(current.id, name)
      }
      const styleOf = rect => ({
        left: `${Math.min(1, Math.max(0, rect.x)) * 100}%`,
        top: `${Math.min(1, Math.max(0, rect.y)) * 100}%`,
        width: `${Math.min(1, Math.max(0, rect.w)) * 100}%`,
        height: `${Math.min(1, Math.max(0, rect.h)) * 100}%`,
      })
      // The one menu both PDF surfaces share. `FallbackMenu` is the existing
      // floating-menu primitive; a portal lifts it out of the page's stacking
      // context so a scaled or panned page cannot clip it.
      useEffect(() => {
        if (menu === null || typeof document === 'undefined') return undefined
        const timer = window.setTimeout(() => {
          const nodes = document.querySelectorAll('.md-fallback-menu .md-fallback-row')
          const first = nodes.length === 0 ? null : nodes[nodes.length - 1]
          if (first !== null && first instanceof HTMLElement) first.focus()
        }, 0)
        return () => window.clearTimeout(timer)
      }, [menu])
      const menuRows = menu === null
        ? []
        : [
          {
            id: 'ask',
            label: format('questionAddToChat'),
            disabled: typeof props.onAsk !== 'function',
            run: () => { if (typeof props.onAsk === 'function') props.onAsk(menu.question) },
          },
          { id: 'delete', label: format('trashAction'), run: () => props.onDelete(menu.question.id) },
        ]
      const questionMenu = menu === null || typeof document === 'undefined'
        ? null
        : createPortal(h(FallbackMenu, {
          x: menu.x,
          y: menu.y,
          rows: menuRows,
          onClose: () => setMenu(null),
        }), document.body)
      return h('div', {
        className: 'md-questions',
        'data-active': active ? 'true' : undefined,
        'data-reading': reading ? 'true' : undefined,
        'data-readonly': readonly ? 'true' : undefined,
        ref: layer,
        onPointerDown: beginCreate,
        onPointerMove: moveCreate,
        onPointerUp: endCreate,
        onPointerCancel: () => setDraft(null),
      },
        props.questions.map((question, index) => {
          const label = questionLabelOf(question, index)
          const live = drag !== null && drag.id === question.id
            ? resizeQuestionRect(drag.origin, drag.mode, drag.delta[0], drag.delta[1])
            : question.rect
          return h('div', {
            key: question.id,
            className: 'md-question',
            style: styleOf(live),
            'data-flash': props.flash === question.id ? 'true' : undefined,
            onPointerDown: event => beginDrag(event, question, 'move'),
            onPointerMove: moveDrag,
            onPointerUp: endDrag,
            // Double-clicking the mark itself opens its name: the label above
            // the box is a small target and must not be the only way in. While a
            // tool has the pointer captured, its clicks are reported on the mark,
            // which is exactly where this handler sits.
            onDoubleClick: event => {
              if (readonly) return
              if (insideOf(event.target, '.md-question-input')) return
              event.preventDefault()
              event.stopPropagation()
              setEditing({ id: question.id, value: question.name })
            },
            onContextMenu: event => {
              if (readonly) return
              // A right press in the rename field belongs to the field.
              if (insideOf(event.target, '.md-question-input')) {
                event.preventDefault()
                event.stopPropagation()
                return
              }
              // A right press on the mark opens the mark's own menu in both
              // reading and drawing modes; a press on the empty page is left to
              // the page (no menu, as before).
              event.preventDefault()
              event.stopPropagation()
              setEditing(null)
              setMenu({ x: event.clientX, y: event.clientY, question: { ...question, name: label } })
            },
          },
            editing !== null && editing.id === question.id
              // The wrapper carries the class in both UI modes: the host input
              // uses its own class name, so the field has to be found by
              // something the wrapper always provides.
              ? h('div', { className: 'md-question-input' }, h(KitInput, {
                value: editing.value,
                autoFocus: true,
                'aria-label': format('questionRename'),
                onChange: value => setEditing({ id: question.id, value }),
                onKeyDown: event => {
                  if (event.key === 'Enter') {
                    event.preventDefault()
                    commitRename()
                  } else if (event.key === 'Escape') {
                    event.preventDefault()
                    event.stopPropagation()
                    setEditing(null)
                  }
                },
                onBlur: commitRename,
              }))
              : h('span', {
                // A label, not a handle: the double-click that renames it is
                // handled by the mark it sits on, because a captured pointer
                // reports its clicks there, not on the label.
                className: 'md-question-name',
                title: format('questionNameHint'),
              }, label),
            ['nw', 'ne', 'sw', 'se'].map(corner => h('span', {
              key: corner,
              className: `md-question-handle md-question-${corner}`,
              'aria-hidden': true,
              onPointerDown: event => beginDrag(event, question, corner),
              onPointerMove: moveDrag,
              onPointerUp: endDrag,
            }))
          )
        }),
        draft === null
          ? null
          : h('div', { className: 'md-question md-question-draft', style: styleOf(questionRect(draft.from, draft.to)) }),
        questionMenu
      )
    }

    /**
     * Replace one chapter's question marks.
     * @param {string} bookId - book id.
     * @param {string} code - chapter code.
     * @param {{ next: number, questions: object[] }} payload - the list to keep.
     * @returns {Promise<{ next: number, questions: object[] }>} what the Host stored.
     */
    async function saveChapterQuestions(bookId, code, payload) {
      const result = await request('PUT', 'questions', { book: bookId, code, next: payload.next, questions: payload.questions })
      const next = Number(result !== null && result !== undefined ? result.next : NaN)
      return {
        next: Number.isFinite(next) && next > 0 ? Math.round(next) : payload.next,
        questions: sortQuestions(result !== null && result !== undefined && Array.isArray(result.questions) ? result.questions : payload.questions),
      }
    }

    /**
     * Announce a question edit: the other end (and the chapter list) re-reads
     * the chapter's marks. Like the annotation counter, the link owns it.
     * @param {string} bookId - book id.
     * @param {string} code - chapter code.
     * @param {'reader'|'side'} origin - which end edited.
     * @returns {number} the new counter value.
     */
    function bumpQuestionRev(bookId, code, origin) {
      const link = viewLink(bookId, code)
      const next = (Number(link.state.questionRev) || 0) + 1
      syncView(bookId, code, { questionRev: next }, origin)
      return next
    }

export {
  ChapterQuestions,
  QuestionMarks,
  loadChapterQuestions,
  questionRect,
  QUESTION_MIN_W,
  QUESTION_MIN_H,
  resizeQuestionRect,
  sortQuestions,
  saveChapterQuestions,
  bumpQuestionRev,
}
