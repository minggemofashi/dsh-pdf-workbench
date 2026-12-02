/**
 * Blank sheets: the chapter's blank list and the sheet editor that opens from
 * it. A blank is a page-sized drawing surface kept beside the book, with its
 * own small undo history.
 *
 * The gesture factory, the shape list and the note-font defaults travel with
 * the editor because they were written for it; they should move to
 * `features/ink/` and `shared/note-style.js` when the reader itself is cut.
 * @module dsh-pdf-workbench/client/features/blanks/blanks
 */

import React from 'react'
import { ColorFieldButton, NOTE_SIZES, NoteEditor, inkEraseReach, isMonoInk, penPalette, sameList } from '../ink/controls.js'
import { InkMarks, NOTE_FONTS, ShapeMark, paperInkColor } from '../ink/marks.js'
import { ERASER_ICON, annotIcon } from '../reader/icons.js'
import { useChapterView } from '../reader/state.js'
import { errorText, request } from '../../shared/api.js'
import { formatTime } from '../../shared/format.js'
import { inkHit, inkPointOfFree, noteBox, smoothStroke } from '../../shared/geometry.js'
import { KitButton, KitModal, NoticeBar } from '../../shared/kit.js'
import { format } from '../../shared/locale.js'
import { h, useEffect, useRef, useState } from '../../shared/react.js'
import { NOTE_FONT_KEY } from '../../shared/storage-keys.js'
import { blankBounds, blankThumb, exportBlankPng } from './export.js'
import { BLANKS_CHANGED_EVENT, EDIT_BLANK_EVENT } from '../../shared/events.js'
import { blankSideTarget, sideAddress } from '../../shared/side-panel.js'
import { clientContext } from '../../shared/plugin-context.js'
import { requestDeskOpen } from '../sessions/host.js'

    /** Steps one blank sheet can undo. */
    const BLANK_HISTORY_LIMIT = 40

    /**
     * The A4 reference of the canvas: ink is stored in fractions of this sheet,
     * so 1 unit is 794x1123 canvas pixels at zoom 1. The sheet itself is only a
     * shadow in the middle of the canvas.
     */
    const BLANK_UNIT = { width: 794, height: 1123 }

    /** The canvas the viewport can pan over: 17 x 17 sheets around the origin. */
    const BLANK_WORLD = { u0: -8, v0: -8, uw: 17, vh: 17 }

    /** Zoom limits for the blank canvas. */
    const BLANK_ZOOM_MIN = 0.2
    const BLANK_ZOOM_MAX = 4

    /**
     * The chapter's blank-paper cards: one row per sheet, a New button and the
     * sheet itself when one is opened. The list carries metadata only; the marks
     * are fetched with the card that is opened, so a chapter with many sheets
     * still lists in one round trip.
     * @param {{ bookId: string, code: string }} props - the chapter the sheets belong to.
     * @returns {import('react').ReactElement} the group.
     */
    function ChapterBlanks(props) {
      const [items, setItems] = useState([])
      const [loaded, setLoaded] = useState(false)
      const [error, setError] = useState('')
      const [creating, setCreating] = useState(false)
      const [blank, setBlank] = useState(null)
      const [revision, setRevision] = useState(0)
      const view = useChapterView(props.bookId, props.code)
      const currentPage = Math.max(1, Math.round(Number(view.page) || 1))
      const listPath = `blanks?book=${encodeURIComponent(props.bookId)}&code=${encodeURIComponent(props.code)}`
      useEffect(() => {
        let cancelled = false
        void request('GET', listPath).then(payload => {
          if (cancelled) return
          setItems(Array.isArray(payload.items) ? payload.items : [])
          setLoaded(true)
        }).catch(reason => {
          if (cancelled) return
          setLoaded(true)
          setError(errorText(reason))
        })
        return () => { cancelled = true }
      }, [listPath, revision])
      const label = item => (item.title === '' ? format('blankCardName', { time: formatTime(item.createdAt) }) : item.title)
      const create = async () => {
        if (creating) return
        setCreating(true)
        setError('')
        try {
          const payload = await request('POST', 'blanks', {
            book: props.bookId,
            code: props.code,
            title: format('blankDefaultTitle', { time: formatTime(Date.now()) }),
          })
          if (payload.blank !== null && typeof payload.blank === 'object') setBlank(payload.blank)
          setRevision(value => value + 1)
        } catch (reason) {
          setError(`${format('blankCreateFailed')}${errorText(reason)}`)
        } finally {
          setCreating(false)
        }
      }
      const openBlank = async item => {
        // Beside the PDF, never on top of it: the workbench opens the chapter's
        // reader and puts the sheet in its right column.
        requestDeskOpen(props.bookId, props.code, currentPage, item.id)
      }
      const remove = async item => {
        const confirmFn = typeof window === 'undefined' ? undefined : window.confirm
        if (typeof confirmFn === 'function' && !confirmFn(format('blankDeleteConfirm', { title: label(item) }))) return
        setError('')
        try {
          await request('DELETE', `${listPath}&id=${encodeURIComponent(item.id)}`)
          setRevision(value => value + 1)
        } catch (reason) {
          setError(`${format('blankDeleteFailed')}${errorText(reason)}`)
        }
      }
      /**
       * Pin one sheet to the page the reader is on, or remove its card.
       * The Host preserves the marks when the body carries only a placement.
       * @param {object} item - the list row.
       * @param {boolean} pin - true to pin, false to remove.
       * @returns {Promise<void>} completion.
       */
      /**
       * Export one sheet from the list without opening the editor.
       * @param {object} item - the list row.
       * @returns {Promise<void>} completion.
       */
      const exportItem = async item => {
        setError('')
        try {
          const payload = await request('GET', `${listPath}&id=${encodeURIComponent(item.id)}`)
          if (payload.blank === null || typeof payload.blank !== 'object') throw new Error(format('blankLoadFailed'))
          await exportBlankPng(payload.blank, payload.blank.elements, item.title === '' ? format('blankTitle') : item.title)
        } catch (reason) {
          setError(`${format('blankExportFailed')}${errorText(reason)}`)
        }
      }
      const place = async (item, pin) => {
        setError('')
        try {
          await request('PUT', 'blanks', {
            book: props.bookId,
            code: props.code,
            id: item.id,
            placement: pin
              ? { page: currentPage, x: 0.62, y: 0.12, w: 0.26, h: 0.36 }
              : null,
          })
          setRevision(value => value + 1)
          window.dispatchEvent(new Event(BLANKS_CHANGED_EVENT))
        } catch (reason) {
          setError(`${format('blankPlaceFailed')}${errorText(reason)}`)
        }
      }
      return h('div', { className: 'md-session-group md-blank-group' },
        h('div', { className: 'md-session-group-head' },
          h('span', { className: 'md-session-mode' }, format('blanksTitle')),
          h(KitButton, {
            type: 'button',
            className: 'md-btn md-btn-small',
            disabled: creating,
            title: format('blankNewHint'),
            onClick: create,
          }, creating ? format('creating') : `＋ ${format('blankNew')}`)
        ),
        error === '' ? null : h(NoticeBar, { className: 'md-alert md-alert-inline', role: 'alert', resetKey: error },
          h('span', { className: 'md-alert-text' }, error)),
        !loaded
          ? h('p', { className: 'md-session-state' }, format('loading'))
          : items.length === 0
            ? h('p', { className: 'md-session-state' }, format('blanksEmpty'))
            : h('ul', { className: 'md-session-list md-blank-list' },
              items.map(item => h('li', { key: item.id, className: 'md-session-row' },
                h(KitButton, {
                  type: 'button',
                  className: 'md-session',
                  title: `${label(item)} · ${format('blankOpenHint')}`,
                  'aria-label': `${format('blankOpen')}：${label(item)}`,
                  onClick: () => openBlank(item),
                },
                  h('span', { className: 'md-session-name' }, label(item)),
                  h('span', { className: 'md-session-time', 'aria-hidden': true },
                    item.placement === null || item.placement === undefined
                      ? formatTime(item.updatedAt)
                      : format('blankPinned', { page: item.placement.page }))
                ),
                h('span', { className: 'md-session-actions' },
                  h(KitButton, {
                    type: 'button',
                    className: 'md-icon-btn',
                    title: format('blankExport'),
                    'aria-label': `${format('blankExport')}：${label(item)}`,
                    onClick: () => exportItem(item),
                  }, '⤓'),
                  h(KitButton, {
                    type: 'button',
                    className: 'md-icon-btn',
                    title: item.placement === null || item.placement === undefined
                      ? format('blankPinHint', { page: currentPage })
                      : format('blankUnpinHint'),
                    'aria-label': item.placement === null || item.placement === undefined
                      ? format('blankPin')
                      : format('blankUnpin'),
                    onClick: () => place(item, item.placement === null || item.placement === undefined),
                  }, item.placement === null || item.placement === undefined ? '贴' : '撤'),
                  h(KitButton, {
                    type: 'button',
                    className: 'md-icon-btn',
                    title: format('blankDelete'),
                    'aria-label': `${format('blankDelete')}：${label(item)}`,
                    onClick: () => remove(item),
                  }, '×')
                )
              ))
            ),
        blank === null
          ? null
          : h(BlankView, {
            blank,
            bookId: props.bookId,
            code: props.code,
            onClose: () => {
              setBlank(null)
              setRevision(value => value + 1)
            },
          })
      )
    }

    /**
     * The pinned blank-sheet cards on one PDF page. A card is a button, not an
     * annotation: it never joins the marks or undo stack, and it sits above the
     * ink layer so clicking it cannot draw underneath.
     * @param {{ bookId: string, code: string, page: number }} props - the chapter and the page.
     * @returns {import('react').ReactElement | null} the cards and their fallback editor.
     */
    function BlankCards(props) {
      const [items, setItems] = useState([])
      const [fallback, setFallback] = useState(null)
      // Card thumbnails: the list is metadata only, so a pinned card loads its
      // own marks once and draws a cropped SVG of them.
      const [previews, setPreviews] = useState({})
      // Card dragging: `drag` is what the dragged card currently shows (page
      // fractions), `dragRef` keeps the gesture that survives a re-render.
      const [drag, setDrag] = useState(null)
      const dragRef = useRef(null)
      const listPath = `blanks?book=${encodeURIComponent(props.bookId)}&code=${encodeURIComponent(props.code)}`
      useEffect(() => {
        let cancelled = false
        const load = () => {
          void request('GET', listPath).then(payload => {
            if (!cancelled) setItems(Array.isArray(payload.items) ? payload.items : [])
          }).catch(() => {
            if (!cancelled) setItems([])
          })
        }
        load()
        window.addEventListener(BLANKS_CHANGED_EVENT, load)
        // The reader's New blank button creates a sheet and asks this layer to
        // open it, because the editor modal lives here (a card click uses the
        // same path).
        const openRequested = event => {
          const detail = event !== null && event !== undefined && event.detail !== null && event.detail !== undefined
            ? event.detail
            : null
          const id = detail !== null && typeof detail.id === 'string' ? detail.id : ''
          if (id === '') return
          void request('GET', `${listPath}&id=${encodeURIComponent(id)}`).then(payload => {
            if (!cancelled && payload.blank !== null && typeof payload.blank === 'object') setFallback(payload.blank)
          }).catch(() => {})
        }
        window.addEventListener(EDIT_BLANK_EVENT, openRequested)
        return () => {
          cancelled = true
          window.removeEventListener(BLANKS_CHANGED_EVENT, load)
          window.removeEventListener(EDIT_BLANK_EVENT, openRequested)
        }
      }, [listPath])

      // One thumbnail source per card on this page. `updatedAt` is part of the
      // cache key so a saved stroke refreshes the little SVG.
      useEffect(() => {
        const shown = items.filter(item => item.placement !== null && item.placement !== undefined
          && Number(item.placement.page) === Number(props.page))
        const missing = shown.filter(item => previews[item.id] === undefined || previews[item.id].updatedAt !== item.updatedAt)
        if (missing.length === 0) return undefined
        let cancelled = false
        void Promise.all(missing.map(item => request('GET', `${listPath}&id=${encodeURIComponent(item.id)}`)
          .then(payload => ({
            id: item.id,
            updatedAt: item.updatedAt,
            elements: payload.blank !== null && payload.blank !== undefined && Array.isArray(payload.blank.elements) ? payload.blank.elements : [],
          }))
          .catch(() => ({ id: item.id, updatedAt: item.updatedAt, elements: [] })))).then(loaded => {
          if (cancelled) return
          setPreviews(current => {
            const next = { ...current }
            for (const row of loaded) next[row.id] = row
            return next
          })
        })
        return () => { cancelled = true }
      }, [items, previews, listPath, props.page])

      const cards = items.filter(item => item.placement !== null && item.placement !== undefined
        && Number(item.placement.page) === Number(props.page))
      const open = item => {
        // The sheet opens beside the PDF: the workbench switches to the reader
        // (leaving any conversation page) and puts the editor in its right
        // column. The card's page is the one the sheet is pinned to.
        const pinned = Number(item.placement === null || item.placement === undefined ? 0 : item.placement.page)
        requestDeskOpen(props.bookId, props.code, pinned > 0 ? pinned : Number(props.page) || 1, item.id)
      }
      if (cards.length === 0 && fallback === null) return null
      // A pinned card can be dragged and resized: the placement is a fraction of
      // the page, so the pointer delta is divided by the overlay's own size. The
      // move is written back on release (one request per drag, not per frame); a
      // press that never moved still opens the sheet. Cards are deliberately not
      // clamped to the paper: the annotation plane extends past the page and a
      // sheet is allowed to sit in the margin.
      const dragState = drag
      const clamp = (value, low, high) => Math.min(high, Math.max(low, value))
      const beginDrag = (item, event, mode) => {
        // Only the primary button drags. A right-click removes the card, and
        // without this guard its pointerdown/pointerup pair would also count as
        // a click-without-drag and open the sheet on the way out.
        if (event.button !== 0) return
        event.stopPropagation()
        event.preventDefault()
        try { event.currentTarget.setPointerCapture(event.pointerId) } catch { /* capture is a nicety */ }
        const overlay = event.currentTarget.closest('.md-annot') ?? event.currentTarget.parentElement
        const rect = overlay === null || overlay === undefined ? null : overlay.getBoundingClientRect()
        if (rect === null || rect.width <= 0 || rect.height <= 0) return
        dragRef.current = { item, mode, startX: event.clientX, startY: event.clientY, rect, overlay, moved: false }
      }
      const moveDrag = event => {
        const current = dragRef.current
        if (current === null) return
        // Measure the sheet again on every move: a scrollbar appearing, the pane
        // being resized or the page being re-fitted can move it under the card,
        // and a stale rect made the card chase the page (the "flicker" when a
        // card is dragged past the paper edge).
        const fresh = current.overlay !== null && current.overlay !== undefined
          && typeof current.overlay.getBoundingClientRect === 'function'
          ? current.overlay.getBoundingClientRect()
          : current.rect
        if (fresh.width <= 0 || fresh.height <= 0) return
        const dx = (event.clientX - current.startX) / fresh.width
        const dy = (event.clientY - current.startY) / fresh.height
        if (current.moved !== true
          && Math.abs(event.clientX - current.startX) < 3
          && Math.abs(event.clientY - current.startY) < 3) return
        current.moved = true
        const placement = current.item.placement
        if (current.mode === 'resize') {
          // Damped: a full 1:1 delta felt twitchy in the narrow column, so the
          // card grows at 60% of the pointer movement.
          const gain = 0.6
          setDrag({
            id: current.item.id,
            x: placement.x,
            y: placement.y,
            w: clamp(placement.w + dx * gain, 0.06, 1.6),
            h: clamp(placement.h + dy * gain, 0.06, 1.6),
          })
        } else {
          setDrag({
            id: current.item.id,
            x: clamp(placement.x + dx, -0.6, 1.4),
            y: clamp(placement.y + dy, -0.4, 1.4),
            w: placement.w,
            h: placement.h,
          })
        }
        event.stopPropagation()
      }
      const endDrag = event => {
        const current = dragRef.current
        if (current === null) return
        dragRef.current = null
        const shown = drag
        setDrag(null)
        event.stopPropagation()
        if (current.moved !== true || shown === null) {
          open(current.item)
          return
        }
        void request('PUT', 'blanks', {
          book: props.bookId,
          code: props.code,
          id: current.item.id,
          placement: { ...current.item.placement, x: shown.x, y: shown.y, w: shown.w, h: shown.h },
        }).then(() => {
          window.dispatchEvent(new Event(BLANKS_CHANGED_EVENT))
        }).catch(() => { /* the card snaps back to its stored spot */ })
      }
      const cancelDrag = event => {
        dragRef.current = null
        setDrag(null)
        event.stopPropagation()
      }
      // Right-click takes the sheet off this page but keeps the sheet: the
      // strokes are the reader's work, and the reading toolbar's 导入白纸 puts it
      // back. Deleting a sheet stays in the chapter's blank list, where it is an
      // explicit × beside the title.
      const unpin = item => {
        void request('PUT', 'blanks', {
          book: props.bookId,
          code: props.code,
          id: item.id,
          placement: null,
        }).then(() => {
          window.dispatchEvent(new Event(BLANKS_CHANGED_EVENT))
        }).catch(() => { /* the card stays where it is */ })
      }
      return h(React.Fragment, null,
        cards.map(item => {
          const live = dragState !== null && dragState.id === item.id ? dragState : item.placement
          const preview = previews[item.id]
          const thumb = preview !== undefined ? blankThumb(preview.elements, BLANK_UNIT) : ''
          return h('button', {
            key: item.id,
            type: 'button',
            className: dragState !== null && dragState.id === item.id ? 'md-blank-card md-blank-card-dragging' : 'md-blank-card',
            title: `${item.title === '' ? format('blankTitle') : item.title} · ${format('blankCardHint')}`,
            'aria-label': `${format('blankOpen')}：${item.title === '' ? format('blankTitle') : item.title}`,
            style: {
              left: `${live.x * 100}%`,
              top: `${live.y * 100}%`,
              width: `${live.w * 100}%`,
              height: `${live.h * 100}%`,
            },
            onPointerDown: event => beginDrag(item, event, 'move'),
            onPointerMove: moveDrag,
            onPointerUp: endDrag,
            onPointerCancel: cancelDrag,
            onContextMenu: event => {
              event.preventDefault()
              event.stopPropagation()
              unpin(item)
            },
            onDoubleClick: event => event.stopPropagation(),
          },
            h('span', { className: 'md-blank-card-paper', 'aria-hidden': true },
              thumb === ''
                ? null
                : h('img', {
                  className: 'md-blank-card-thumb',
                  src: thumb,
                  alt: '',
                  draggable: false,
                })),
            h('span', { className: 'md-blank-card-title' }, item.title === '' ? format('blankTitle') : item.title),
            h('span', {
              className: 'md-blank-card-resize',
              'aria-hidden': true,
              onPointerDown: event => beginDrag(item, event, 'resize'),
              onPointerMove: moveDrag,
              onPointerUp: endDrag,
              onPointerCancel: cancelDrag,
            }))
        }),
        fallback === null
          ? null
          : h(BlankView, {
            blank: fallback,
            bookId: props.bookId,
            code: props.code,
            onClose: () => setFallback(null),
          }))
    }

    /**
     * Pick one sheet from this chapter's pile and pin it to the page being read.
     *
     * The reading toolbar used to pin "the newest unpinned sheet, or a freshly
     * created one", which put an arbitrary sheet on the page and made the choice
     * invisible: after a right-click takes a card away there was no way to say
     * *which* sheet comes back. This dialog is that choice.
     * @param {{ bookId: string, code: string, page: number, onClose: Function, onPicked: Function }} props - the chapter, the page and the callbacks.
     * @returns {import('react').ReactElement} the dialog.
     */
    function BlankPicker(props) {
      const [items, setItems] = useState(null)
      const [error, setError] = useState('')
      const [busy, setBusy] = useState('')
      const listPath = `blanks?book=${encodeURIComponent(props.bookId)}&code=${encodeURIComponent(props.code)}`
      useEffect(() => {
        let cancelled = false
        void request('GET', listPath).then(payload => {
          if (cancelled) return
          setItems(Array.isArray(payload.items) ? payload.items : [])
        }).catch(reason => {
          if (cancelled) return
          setItems([])
          setError(errorText(reason))
        })
        return () => { cancelled = true }
      }, [listPath])
      const label = item => (item.title === '' ? format('blankCardName', { time: formatTime(item.createdAt) }) : item.title)
      const pin = item => {
        if (busy !== '') return
        setBusy(item.id)
        setError('')
        void request('PUT', 'blanks', {
          book: props.bookId,
          code: props.code,
          id: item.id,
          // The same placement the chapter's blank list sends: one default spot
          // per page, draggable afterwards.
          placement: { page: props.page, x: 0.62, y: 0.12, w: 0.26, h: 0.36 },
        }).then(() => {
          window.dispatchEvent(new Event(BLANKS_CHANGED_EVENT))
          if (typeof props.onPicked === 'function') props.onPicked(item)
        }).catch(reason => {
          setBusy('')
          setError(`${format('blankPlaceFailed')}${errorText(reason)}`)
        })
      }
      return h(KitModal, {
        title: format('blankPinButton'),
        onClose: props.onClose,
      },
        h('p', { className: 'md-session-state' }, format('blankImportHint', { page: props.page })),
        error === '' ? null : h(NoticeBar, { className: 'md-alert md-alert-inline', role: 'alert', resetKey: error },
          h('span', { className: 'md-alert-text' }, error)),
        items === null
          ? h('p', { className: 'md-session-state' }, format('loading'))
          : items.length === 0
            ? h('p', { className: 'md-session-state' }, format('blanksEmpty'))
            : h('ul', { className: 'md-session-list md-blank-list', style: { maxHeight: '46vh', overflowY: 'auto' } },
              items.map(item => {
                const pinned = item.placement !== null && item.placement !== undefined
                return h('li', { key: item.id, className: 'md-session-row' },
                  h(KitButton, {
                    type: 'button',
                    className: 'md-session',
                    title: format('blankPinHint', { page: props.page }),
                    'aria-label': `${format('blankPinButton')}：${label(item)}`,
                    disabled: busy !== '' && busy !== item.id,
                    onClick: () => pin(item),
                  },
                    h('span', { className: 'md-session-name' }, label(item)),
                    h('span', { className: 'md-session-time', 'aria-hidden': true },
                      pinned ? format('blankPinned', { page: item.placement.page }) : format('blankNotPinned'))
                  ))
              })))
    }

    /**
     * The right-column blank editor: a loading shell around the same sheets the
     * modal uses, without the modal.
     * @param {{ useTabInfo: Function }} props - the slot's tab information hook.
     * @returns {import('react').ReactElement} the editor.
     */
    function BlankSideView(props) {
      const info = props.useTabInfo()
      const target = blankSideTarget(info.tab.contentId)
      const [blank, setBlank] = useState(null)
      const [error, setError] = useState('')
      useEffect(() => {
        if (target === null) return undefined
        let cancelled = false
        void request('GET', `blanks?book=${encodeURIComponent(target.bookId)}&code=${encodeURIComponent(target.code)}&id=${encodeURIComponent(target.id)}`)
          .then(payload => {
            if (cancelled) return
            if (payload.blank !== null && typeof payload.blank === 'object') setBlank(payload.blank)
            else setError(format('blankLoadFailed'))
          })
          .catch(reason => {
            if (!cancelled) setError(`${format('blankLoadFailed')}：${errorText(reason)}`)
          })
        return () => { cancelled = true }
      }, [target === null ? '' : `${target.bookId}|${target.code}|${target.id}`])
      // The sheet belongs beside the PDF, not in the shell's right column: hand
      // the request to the workbench (which switches the main panel back to the
      // reader) and give the column back.
      const paneKey = target === null ? '' : `${target.bookId}|${target.code}|${target.id}`
      useEffect(() => {
        if (target === null) return
        requestDeskOpen(target.bookId, target.code, undefined, target.id)
        const layout = clientContext === null ? null : clientContext.get('layout')
        if (layout !== null && layout !== undefined && typeof layout.closeRightbar === 'function') {
          try {
            layout.closeRightbar()
          } catch {
            // the column is already closing
          }
        }
      }, [paneKey])
      if (target === null) return h('div', { className: 'md-reader-state', role: 'alert' }, format('sideForeign'))
      if (blank === null) return h('div', { className: 'md-reader-state', role: error === '' ? 'status' : 'alert' }, error === '' ? format('loading') : error)
      return h('div', { className: 'md-blank-side' }, h(BlankView, {
        blank,
        bookId: target.bookId,
        code: target.code,
        inline: true,
        onSaved: next => setBlank(next),
        // Closing the inline editor hands the right column back to the chapter
        // it came from instead of leaving an empty tab behind.
        onClose: () => {
          const sidebar = clientContext === null ? null : clientContext.get('sidebarRight')
          if (sidebar === null || sidebar === undefined || typeof sidebar.openResource !== 'function') return
          try {
            sidebar.openResource(sideAddress(target.bookId, target.code), { destination: 'sidebar' })
          } catch {
            // A refused address leaves the editor where it is.
          }
        },
      }))
    }

    /**
     * The right-column tab title for a blank sheet.
     * @param {{ useTabInfo: Function }} props - the slot's tab information hook.
     * @returns {string} the title.
     */
    function BlankSideTitle(props) {
      const info = props.useTabInfo()
      return blankSideTarget(info.tab.contentId) === null ? format('sideForeign') : format('blankTitle')
    }

    /**
     * One A4 blank sheet: a white page with the reader's pen, eraser, text boxes
     * and shapes, and nothing else. It is a leaf surface — no PDF document, no
     * page order, no shared plane — so it keeps one array of marks instead of a
     * page store. Marks are committed to the chapter's blank file on a short
     * debounce; closing the sheet flushes whatever is still pending.
     * @param {{ blank: object, bookId: string, code: string, onClose: Function, inline?: boolean }} props - the sheet, its chapter and the close handler.
     * @returns {import('react').ReactElement} the sheet in a modal, or inline in the right column.
     */
    function BlankView(props) {
      const blank = props.blank
      const [elements, setElements] = useState(() => (Array.isArray(blank.elements) ? blank.elements : []))
      const elementsRef = useRef(Array.isArray(blank.elements) ? blank.elements : [])
      const [tool, setTool] = useState('pen')
      const [color, setColor] = useState(() => defaultNoteStyle().color)
      const [width, setWidth] = useState(2)
      const [noteStyle] = useState(() => defaultNoteStyle())
      const [draftStroke, setDraftStroke] = useState(null)
      const [shapeDraft, setShapeDraft] = useState(null)
      const [textDraft, setTextDraft] = useState(null)
      const [noteEdit, setNoteEdit] = useState(null)
      const [status, setStatus] = useState('')
      const [saveError, setSaveError] = useState('')
      const [historyTick, setHistoryTick] = useState(0)
      const pageRef = useRef(null)
      const strokeDraftRef = useRef(null)
      const shapeDraftRef = useRef(null)
      const erasing = useRef(false)
      const noteText = useRef('')
      const noteEditRef = useRef(null)
      noteEditRef.current = noteEdit
      const undoRef = useRef([])
      const redoRef = useRef([])
      const saveTimer = useRef(null)
      const dirty = useRef(false)
      const boxWidth = useRef(794)
      // The canvas viewport: `view === null` means "not measured yet", so the
      // mount effect can fit the paper (or the ink) into the pane first.
      const [view, setView] = useState(() => {
        const stored = blank.view
        if (stored === null || stored === undefined || typeof stored !== 'object') return null
        const zoom = Number(stored.zoom)
        const x = Number(stored.x)
        const y = Number(stored.y)
        if (!Number.isFinite(zoom) || !Number.isFinite(x) || !Number.isFinite(y)) return null
        if (zoom === 1 && x === 0 && y === 0) return null
        return {
          x,
          y,
          zoom: Math.min(BLANK_ZOOM_MAX, Math.max(BLANK_ZOOM_MIN, zoom)),
        }
      })
      const viewRef = useRef(view)
      const viewportRef = useRef(null)
      const panRef = useRef(null)
      const viewTimer = useRef(null)
      const fitted = useRef(false)
      const applyView = next => {
        viewRef.current = next
        setView(next)
        return next
      }
      /** Measure the pane; used by the first fit and by the zoom buttons. */
      const paneSize = () => {
        const node = viewportRef.current
        return node === null ? { width: 600, height: 800 } : { width: node.clientWidth || 600, height: node.clientHeight || 800 }
      }
      /** Zoom and offset that put `box` (A4 fractions) in the middle of the pane. */
      const fitView = (box, width, height) => {
        const pad = 32
        const boxW = Math.max(0.05, box.w * BLANK_UNIT.width)
        const boxH = Math.max(0.05, box.h * BLANK_UNIT.height)
        const zoom = Math.min(BLANK_ZOOM_MAX, Math.max(BLANK_ZOOM_MIN,
          Math.min((width - pad * 2) / boxW, (height - pad * 2) / boxH, 1.5)))
        // The world starts at u0/v0, so a mark at fraction `x` sits (x - u0)
        // sheets into it; `x` is the translate that puts the box in the middle.
        return {
          x: (box.x - BLANK_WORLD.u0) * BLANK_UNIT.width * zoom - (width - boxW * zoom) / 2,
          y: (box.y - BLANK_WORLD.v0) * BLANK_UNIT.height * zoom - (height - boxH * zoom) / 2,
          zoom,
        }
      }
      const fitTo = () => {
        const size = paneSize()
        const box = blankBounds(elementsRef.current)
        applyView(fitView(box === null ? { x: 0, y: 0, w: 1, h: 1 } : box, size.width, size.height))
        flushView()
      }
      /** Persist the viewport on its own debounce; panning is not a mark edit. */
      const flushView = () => {
        if (viewTimer.current !== null) {
          window.clearTimeout(viewTimer.current)
          viewTimer.current = null
        }
        const current = viewRef.current
        if (current === null) return
        void request('PUT', 'blanks', {
          book: props.bookId,
          code: props.code,
          id: blank.id,
          view: { x: current.x, y: current.y, zoom: current.zoom },
        }).then(payload => {
          if (typeof props.onSaved === 'function' && payload.blank !== undefined) props.onSaved(payload.blank)
        }).catch(() => { /* the next save writes it again */ })
      }
      const scheduleView = () => {
        if (viewTimer.current !== null) window.clearTimeout(viewTimer.current)
        viewTimer.current = window.setTimeout(() => {
          viewTimer.current = null
          flushView()
        }, 600)
      }
      useEffect(() => {
        if (fitted.current || view !== null) return
        fitted.current = true
        const size = paneSize()
        const box = blankBounds(elementsRef.current)
        applyView(fitView(box === null ? { x: 0, y: 0, w: 1, h: 1 } : box, size.width, size.height))
      }, [view])
      useEffect(() => () => {
        if (viewTimer.current !== null) {
          window.clearTimeout(viewTimer.current)
          viewTimer.current = null
        }
      }, [])
      void historyTick

      const flush = async () => {
        if (saveTimer.current !== null) {
          window.clearTimeout(saveTimer.current)
          saveTimer.current = null
        }
        if (!dirty.current) return
        try {
          const payload = await request('PUT', 'blanks', {
            book: props.bookId,
            code: props.code,
            id: blank.id,
            title: blank.title,
            elements: elementsRef.current,
          })
          dirty.current = false
          setStatus('saved')
          setSaveError('')
          if (typeof props.onSaved === 'function' && payload.blank !== undefined) props.onSaved(payload.blank)
          window.dispatchEvent(new Event(BLANKS_CHANGED_EVENT))
        } catch (reason) {
          setStatus('error')
          setSaveError(`${format('blankSaveFailed')}${errorText(reason)}`)
        }
      }
      const schedule = () => {
        dirty.current = true
        setStatus('saving')
        if (saveTimer.current !== null) window.clearTimeout(saveTimer.current)
        saveTimer.current = window.setTimeout(() => {
          saveTimer.current = null
          void flush()
        }, 700)
      }
      // One undo step per gesture, per text box and per clear: the callers push
      // the state that is about to change, then commit the new list.
      const record = () => {
        undoRef.current.push(elementsRef.current)
        if (undoRef.current.length > BLANK_HISTORY_LIMIT) undoRef.current.shift()
        setHistoryTick(value => value + 1)
      }
      const commit = next => {
        if (sameList(elementsRef.current, next)) return
        redoRef.current = []
        elementsRef.current = next
        setElements(next)
        schedule()
        setHistoryTick(value => value + 1)
      }
      const apply = next => {
        elementsRef.current = next
        setElements(next)
        schedule()
        setHistoryTick(value => value + 1)
      }
      const undo = () => {
        const previous = undoRef.current.pop()
        if (previous === undefined) return
        redoRef.current.push(elementsRef.current)
        apply(previous)
      }
      const redo = () => {
        const next = redoRef.current.pop()
        if (next === undefined) return
        undoRef.current.push(elementsRef.current)
        apply(next)
      }
      // A gesture that commits nothing (a tap with the pen) must not leave an
      // empty undo step behind.
      const endGesture = () => {
        const snapshot = undoRef.current[undoRef.current.length - 1]
        if (snapshot !== undefined && snapshot === elementsRef.current) {
          undoRef.current.pop()
          setHistoryTick(value => value + 1)
        }
      }
      const saveNote = () => {
        const draft = noteEditRef.current
        if (draft === null) return
        const text = noteText.current
        setNoteEdit(null)
        if (draft.index < 0 && text.trim() === '') return
        const entry = {
          kind: 'text',
          x: draft.x, y: draft.y, w: draft.w, h: draft.h,
          text,
          color: draft.color,
          fontSize: draft.fontSize,
          fontFamily: draft.fontFamily,
          textAlign: draft.textAlign,
          fontWeight: draft.fontWeight,
          fontStyle: draft.fontStyle,
        }
        record()
        commit(draft.index < 0
          ? [...elementsRef.current, entry]
          : elementsRef.current.map((item, index) => (index === draft.index ? entry : item)))
      }
      const openNote = (box, index) => {
        const existing = index < 0 ? null : elementsRef.current[index] ?? null
        const style = existing === null ? noteStyle : existing
        noteText.current = existing === null ? '' : String(existing.text ?? '')
        setNoteEdit({
          id: index,
          index,
          x: box.x, y: box.y, w: box.w, h: box.h,
          text: noteText.current,
          color: typeof style.color === 'string' ? style.color : noteStyle.color,
          fontSize: Number.isFinite(style.fontSize) ? style.fontSize : noteStyle.fontSize,
          fontFamily: typeof style.fontFamily === 'string' ? style.fontFamily : noteStyle.fontFamily,
          textAlign: typeof style.textAlign === 'string' ? style.textAlign : noteStyle.textAlign,
          fontWeight: style.fontWeight === 'bold' ? 'bold' : 'normal',
          fontStyle: style.fontStyle === 'italic' ? 'italic' : 'normal',
        })
      }
      const editText = (index, event) => {
        if (tool !== '') return
        event.preventDefault()
        event.stopPropagation()
        const entry = elementsRef.current[index]
        if (entry === undefined) return
        openNote(noteBox(entry), index)
      }
      const clearAll = () => {
        if (elementsRef.current.length === 0) return
        const confirmFn = typeof window === 'undefined' ? undefined : window.confirm
        if (typeof confirmFn === 'function' && !confirmFn(format('blankClearConfirm'))) return
        record()
        commit([])
      }
      const close = () => {
        if (noteEditRef.current !== null) setNoteEdit(null)
        if (typeof props.onClose === 'function') props.onClose()
      }
      // The last edit goes out on unmount too: the sheet closes, the ink stays.
      useEffect(() => () => {
        if (saveTimer.current !== null) {
          window.clearTimeout(saveTimer.current)
          saveTimer.current = null
        }
        if (!dirty.current) return
        void request('PUT', 'blanks', {
          book: props.bookId,
          code: props.code,
          id: blank.id,
          title: blank.title,
          elements: elementsRef.current,
        }).catch(() => { /* the sheet is gone: the next open shows what was stored */ })
      }, [])
      // The eraser is a screen-pixel pad: at 2x zoom the same pad covers half
      // as much of the canvas, which is what an eraser in the hand does.
      const eraseReach = widthPx => inkEraseReach(widthPx, BLANK_UNIT.width * (viewRef.current === null ? 1 : viewRef.current.zoom))
      const inkGestures = createInkGestures({
        tool,
        strokesRef: elementsRef,
        draftRef: strokeDraftRef,
        erasing,
        saveAnnots: next => commit(next),
        setDraftStroke,
        hitTest: (entry, point) => inkHit(entry, point, eraseReach),
        eraseHit: (entry, point) => inkHit(entry, point, eraseReach),
        color,
        width,
        smooth: true,
        sample: (event, point) => {
          const pressure = Number(event.pressure)
          return [point[0], point[1], Number.isFinite(pressure) && pressure > 0 ? Math.min(1, Math.max(0.05, pressure)) : 0.5]
        },
        shapeTools: SHAPE_TOOLS,
        shapeDraftRef,
        setShapeDraft,
      })
      /** Pointer position as an A4 fraction of the endless canvas. */
      const pointOf = event => {
        const node = viewportRef.current
        const current = viewRef.current
        if (node === null || current === null) return null
        const rect = node.getBoundingClientRect()
        if (rect.width === 0 || rect.height === 0) return null
        boxWidth.current = BLANK_UNIT.width * current.zoom
        return [
          BLANK_WORLD.u0 + ((event.clientX - rect.left + current.x) / current.zoom) / BLANK_UNIT.width,
          BLANK_WORLD.v0 + ((event.clientY - rect.top + current.y) / current.zoom) / BLANK_UNIT.height,
        ]
      }
      const beginPan = event => {
        const current = viewRef.current
        if (current === null) return
        panRef.current = { x0: event.clientX, y0: event.clientY, view: current }
        const node = viewportRef.current
        if (node !== null && typeof node.setPointerCapture === 'function') {
          try { node.setPointerCapture(event.pointerId) } catch { /* capture is a nicety */ }
        }
        event.preventDefault()
      }
      const movePan = event => {
        const pan = panRef.current
        if (pan === null) return
        event.preventDefault()
        applyView({
          x: pan.view.x - (event.clientX - pan.x0) / pan.view.zoom,
          y: pan.view.y - (event.clientY - pan.y0) / pan.view.zoom,
          zoom: pan.view.zoom,
        })
      }
      const endPan = () => {
        if (panRef.current === null) return
        panRef.current = null
        flushView()
      }
      const wheel = event => {
        const node = viewportRef.current
        const current = viewRef.current
        if (node === null || current === null) return
        event.preventDefault()
        if (event.ctrlKey || event.metaKey) {
          const rect = node.getBoundingClientRect()
          const px = event.clientX - rect.left
          const py = event.clientY - rect.top
          const worldX = (px + current.x) / current.zoom
          const worldY = (py + current.y) / current.zoom
          const factor = event.deltaY < 0 ? 1.12 : 1 / 1.12
          const zoom = Math.min(BLANK_ZOOM_MAX, Math.max(BLANK_ZOOM_MIN, current.zoom * factor))
          // Keep the canvas point under the pointer still: screen = -x + w*z.
          applyView({ x: worldX * zoom - px, y: worldY * zoom - py, zoom })
        } else {
          const dx = event.shiftKey ? (event.deltaY !== 0 ? event.deltaY : event.deltaX) : event.deltaX
          const dy = event.shiftKey ? 0 : event.deltaY
          applyView({ x: current.x + dx / current.zoom, y: current.y + dy / current.zoom, zoom: current.zoom })
        }
        scheduleView()
      }
      const zoomBy = factor => {
        const current = viewRef.current
        if (current === null) return
        const size = paneSize()
        const px = size.width / 2
        const py = size.height / 2
        const worldX = (px + current.x) / current.zoom
        const worldY = (py + current.y) / current.zoom
        const zoom = Math.min(BLANK_ZOOM_MAX, Math.max(BLANK_ZOOM_MIN, current.zoom * factor))
        applyView({ x: worldX * zoom - px, y: worldY * zoom - py, zoom })
        flushView()
      }
      // React attaches wheel listeners as passive, and Ctrl+wheel is the
      // browser's own zoom gesture: the canvas needs a non-passive listener of
      // its own or zooming the sheet would zoom the whole app instead.
      const wheelRef = useRef(null)
      wheelRef.current = wheel
      useEffect(() => {
        const node = viewportRef.current
        if (node === null) return undefined
        const handler = event => {
          if (wheelRef.current !== null) wheelRef.current(event)
        }
        node.addEventListener('wheel', handler, { passive: false })
        return () => node.removeEventListener('wheel', handler)
      }, [])
      const down = event => {
        if (event.button !== 0) return
        if (tool === '') {
          beginPan(event)
          return
        }
        const point = pointOf(event)
        if (point === null) return
        if (noteEditRef.current !== null) saveNote()
        const node = viewportRef.current
        if (node !== null && typeof node.setPointerCapture === 'function') {
          try { node.setPointerCapture(event.pointerId) } catch { /* capture is a nicety */ }
        }
        event.preventDefault()
        record()
        if (tool === 'text') {
          setTextDraft({ x0: point[0], y0: point[1], x1: point[0], y1: point[1] })
          return
        }
        inkGestures.down(event, point)
      }
      const move = event => {
        if (panRef.current !== null) {
          movePan(event)
          return
        }
        if (textDraft !== null) {
          const point = pointOf(event)
          if (point === null) return
          event.preventDefault()
          setTextDraft(current => (current === null ? null : { ...current, x1: point[0], y1: point[1] }))
          return
        }
        if (strokeDraftRef.current === null && shapeDraftRef.current === null && !erasing.current) return
        const point = pointOf(event)
        if (point === null) return
        event.preventDefault()
        inkGestures.move(event, point)
      }
      const up = () => {
        if (panRef.current !== null) {
          endPan()
          return
        }
        if (textDraft !== null) {
          const draft = textDraft
          setTextDraft(null)
          const w = Math.abs(draft.x1 - draft.x0)
          const h = Math.abs(draft.y1 - draft.y0)
          const box = w > 0.02 && h > 0.015
            ? { x: Math.min(draft.x0, draft.x1), y: Math.min(draft.y0, draft.y1), w, h }
            : { x: draft.x0, y: draft.y0, w: Math.min(0.5, Math.max(0.2, 1 - draft.x0)), h: 0.1 }
          openNote(box, -1)
          endGesture()
          return
        }
        inkGestures.up()
        endGesture()
      }
      const tools = [
        ['', 'annotHand', 'M18 11V6a2 2 0 0 0-4 0v5M14 10V4a2 2 0 0 0-4 0v6M10 10.5V6a2 2 0 0 0-4 0v8M18 8a2 2 0 1 1 4 0v6a8 8 0 0 1-8 8h-2c-2.8 0-4.5-.86-5.99-2.34l-3.6-3.6a2 2 0 0 1 2.83-2.82L7 15'],
        ['pen', 'annotPen', 'M12 20h9M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z'],
        ['erase', 'annotErase', ERASER_ICON],
        ['text', 'annotText', 'M4 6h16M12 6v13M9 19h6'],
        ['line', 'shapeLine', 'M4 20 20 4'],
        ['arrow', 'shapeArrow', 'M4 20 20 4M10 4h10v10'],
        ['rect', 'shapeRect', 'M4 5h16v14H4z'],
        ['diamond', 'shapeDiamond', 'M12 3 21 12 12 21 3 12z'],
        ['ellipse', 'shapeEllipse', 'M12 5c5 0 8 3 8 7s-3 7-8 7-8-3-8-7 3-7 8-7z'],
      ]
      const statusText = status === 'saving'
        ? format('blankSaving')
        : status === 'saved' ? format('blankSaved') : status === 'error' ? format('blankSaveFailed') : ''
      const content = h('div', { className: 'md-blank-body' },
          h('div', { className: 'md-blank-rail', role: 'toolbar', 'aria-label': format('annotTools') },
            tools.map(item => h(KitButton, {
              key: item[0] === '' ? 'hand' : item[0],
              type: 'button',
              className: 'md-rail-btn',
              'data-on': tool === item[0] ? 'true' : undefined,
              'aria-pressed': tool === item[0] ? 'true' : 'false',
              title: format(item[1]),
              'aria-label': format(item[1]),
              onClick: () => setTool(current => (current === item[0] && item[0] !== '' ? '' : item[0])),
            }, annotIcon(item[2]))),
            h('span', { className: 'md-rail-sep', 'aria-hidden': true }),
            h('div', { className: 'md-blank-colors' },
              penPalette(false).map((option, index) => h(KitButton, {
                key: option,
                type: 'button',
                className: 'md-note-color',
                style: { background: option },
                'data-on': (index === 0 ? isMonoInk(color) : color === option) ? 'true' : undefined,
                'aria-label': option,
                onMouseDown: event => event.preventDefault(),
                onClick: () => setColor(option),
              })),
              h(ColorFieldButton, { value: color, onChange: setColor })),
            h('span', { className: 'md-note-style-row md-blank-width' },
              h('span', { className: 'md-note-style-label' }, format('annotWidthHint')),
              h('input', {
                type: 'range',
                min: 1, max: 10, step: 1,
                value: width,
                'aria-label': format('annotWidthHint'),
                onChange: event => setWidth(Number(event.target.value) || 2),
              }),
              h('span', { className: 'md-note-size-value' }, `${width}px`)
            ),
            h('span', { className: 'md-rail-sep', 'aria-hidden': true }),
            h(KitButton, {
              type: 'button', className: 'md-rail-btn',
              title: format('readerZoomOut'), 'aria-label': format('readerZoomOut'),
              onClick: () => zoomBy(1 / 1.2),
            }, '−'),
            h(KitButton, {
              type: 'button', className: 'md-rail-btn md-blank-zoom',
              title: format('readerFitScreen'), 'aria-label': format('readerFitScreen'),
              onClick: fitTo,
            }, `${Math.round((view === null ? 1 : view.zoom) * 100)}%`),
            h(KitButton, {
              type: 'button', className: 'md-rail-btn',
              title: format('readerZoomIn'), 'aria-label': format('readerZoomIn'),
              onClick: () => zoomBy(1.2),
            }, '+'),
            h('span', { className: 'md-rail-sep', 'aria-hidden': true }),
            h(KitButton, {
              type: 'button', className: 'md-rail-btn',
              disabled: undoRef.current.length === 0,
              title: format('undoHint'), 'aria-label': format('undo'),
              onClick: undo,
            }, annotIcon('M9 14 4 9l5-5M4 9h11a5 5 0 0 1 0 10h-3')),
            h(KitButton, {
              type: 'button', className: 'md-rail-btn',
              disabled: redoRef.current.length === 0,
              title: format('redoHint'), 'aria-label': format('redo'),
              onClick: redo,
            }, annotIcon('M15 14l5-5-5-5M20 9H9a5 5 0 0 0 0 10h3')),
            h(KitButton, {
              type: 'button', className: 'md-rail-btn',
              title: format('annotClearHint'), 'aria-label': format('annotClear'),
              onClick: clearAll,
            }, annotIcon('M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14')),
            h(KitButton, {
              type: 'button', className: 'md-rail-btn',
              title: format('blankExport'), 'aria-label': format('blankExport'),
              onClick: () => {
                void exportBlankPng({ ...blank, size: blank.size }, elementsRef.current, blank.title === '' ? format('blankTitle') : blank.title)
                  .catch(reason => setSaveError(`${format('blankExportFailed')}${errorText(reason)}`))
              },
            }, annotIcon('M12 3v12M7 10l5 5 5-5M4 19h16')),
            h('span', { className: 'md-blank-status', role: 'status', 'data-state': status === '' ? undefined : status }, statusText),
            // Inline (right column) has no modal chrome to close it, so the rail
            // carries its own close button.
            props.inline === true && typeof props.onClose === 'function'
              ? h(KitButton, {
                type: 'button', className: 'md-rail-btn md-blank-close',
                title: format('previewClose'), 'aria-label': format('previewClose'),
                onClick: () => props.onClose(),
              }, annotIcon('M6 6l12 12M18 6 6 18'))
              : null
          ),
          saveError === '' ? null : h('p', { className: 'md-alert-text', role: 'alert' }, saveError),
          h('div', { className: 'md-blank-stage' },
            h('div', {
              className: 'md-blank-viewport',
              ref: viewportRef,
              'data-tool': tool,
              onPointerDown: down,
              onPointerMove: move,
              onPointerUp: up,
              onPointerCancel: up,
              onWheel: wheel,
              onContextMenu: event => event.preventDefault(),
            },
              view === null
                ? null
                : h('div', {
                  className: 'md-blank-world',
                  style: {
                    width: `${BLANK_WORLD.uw * BLANK_UNIT.width}px`,
                    height: `${BLANK_WORLD.vh * BLANK_UNIT.height}px`,
                    transform: `translate(${-view.x}px, ${-view.y}px) scale(${view.zoom})`,
                  },
                },
                  // The old A4 sheet stays visible as a faint paper shadow so the
                  // user keeps a reference; the canvas itself is endless.
                  h('div', {
                    className: 'md-blank-paper',
                    'aria-hidden': true,
                    style: {
                      left: `${(0 - BLANK_WORLD.u0) * BLANK_UNIT.width}px`,
                      top: `${(0 - BLANK_WORLD.v0) * BLANK_UNIT.height}px`,
                    },
                  }),
                  h(InkMarks, {
                    entries: elements,
                    paperInvert: false,
                    viewBox: `${BLANK_WORLD.u0} ${BLANK_WORLD.v0} ${BLANK_WORLD.uw} ${BLANK_WORLD.vh}`,
                    unit: { w: BLANK_UNIT.width, h: BLANK_UNIT.height, u0: BLANK_WORLD.u0, v0: BLANK_WORLD.v0 },
                    noteTitle: tool === '' ? format('annotTextEditHint') : undefined,
                    onNotePointerDown: tool === '' ? (index, event) => event.stopPropagation() : undefined,
                    onNoteDoubleClick: tool === '' ? editText : undefined,
                    drafts: [
                      textDraft === null
                        ? null
                        : h('rect', {
                          key: 'text-draft',
                          x: Math.min(textDraft.x0, textDraft.x1),
                          y: Math.min(textDraft.y0, textDraft.y1),
                          width: Math.abs(textDraft.x1 - textDraft.x0),
                          height: Math.abs(textDraft.y1 - textDraft.y0),
                          fill: 'none',
                          style: { stroke: 'var(--annot-ui-ink, #2f6df6)' },
                          strokeWidth: 1.5,
                          strokeDasharray: '5 4',
                          vectorEffect: 'non-scaling-stroke',
                        }),
                      shapeDraft === null
                        ? null
                        : h('g', { key: 'shape-draft', opacity: 0.8 },
                          h(ShapeMark, {
                            entry: {
                              kind: 'shape',
                              ...shapeDraft,
                              x: Math.min(shapeDraft.x0, shapeDraft.x1),
                              y: Math.min(shapeDraft.y0, shapeDraft.y1),
                              w: Math.abs(shapeDraft.x1 - shapeDraft.x0),
                              h: Math.abs(shapeDraft.y1 - shapeDraft.y0),
                            },
                            roughness: 1,
                          })),
                      draftStroke === null
                        ? null
                        : h('polyline', {
                          key: 'draft-stroke',
                          points: draftStroke.points.map(point => `${point[0]},${point[1]}`).join(' '),
                          fill: 'none',
                          stroke: paperInkColor(draftStroke.color ?? color, false),
                          strokeWidth: draftStroke.width ?? width,
                          opacity: draftStroke.opacity,
                          vectorEffect: 'non-scaling-stroke',
                          strokeLinecap: 'round',
                          strokeLinejoin: 'round',
                        }),
                    ],
                  }),
                  noteEdit === null
                    ? null
                    : h('div', {
                      className: 'md-note-editor-host',
                      style: {
                        left: `${(0 - BLANK_WORLD.u0 + (Number(noteEdit.x) || 0)) * BLANK_UNIT.width}px`,
                        top: `${(0 - BLANK_WORLD.v0 + (Number(noteEdit.y) || 0)) * BLANK_UNIT.height}px`,
                        width: `${(Number.isFinite(noteEdit.w) ? Math.max(0.04, noteEdit.w) : 0.38) * BLANK_UNIT.width}px`,
                        height: `${(Number.isFinite(noteEdit.h) ? Math.max(0.035, noteEdit.h) : 0.09) * BLANK_UNIT.height}px`,
                      },
                    }, h(NoteEditor, {
                      draft: { ...noteEdit, x: 0, y: 0, w: 1, h: 1 },
                      unbounded: true,
                      onChange: value => { noteText.current = value },
                      onSave: saveNote,
                      onCancel: () => setNoteEdit(null),
                    }))
                )
            )
          )
      )
      if (props.inline === true) {
        return h('div', { className: 'md-blank-inline' }, content)
      }
      return h(KitModal, {
        title: blank.title === '' ? format('blankTitle') : `${format('blankTitle')} · ${blank.title}`,
        onClose: close,
        className: 'md-blank-modal',
        contentClassName: 'md-blank-content',
        children: content,
        footer: [h(KitButton, { key: 'close', variant: 'ghost', onClick: close }, format('previewClose'))],
      })
    }

    /**
     * The blank-sheet pane beside the PDF: loads one sheet and renders the
     * editor inline. The reader owns the split, so this is only the loader.
     * @param {{ bookId: string, code: string, id: string, onClose?: Function }} props - the sheet and its chapter.
     * @returns {import('react').ReactElement} the editor, or a loading/error row.
     */
    function BlankPane(props) {
      const [blank, setBlank] = useState(null)
      const [error, setError] = useState('')
      useEffect(() => {
        let cancelled = false
        setBlank(null)
        setError('')
        void request('GET', `blanks?book=${encodeURIComponent(props.bookId)}&code=${encodeURIComponent(props.code)}&id=${encodeURIComponent(props.id)}`)
          .then(payload => {
            if (cancelled) return
            if (payload.blank !== null && payload.blank !== undefined && typeof payload.blank === 'object') setBlank(payload.blank)
            else setError(format('blankLoadFailed'))
          })
          .catch(reason => {
            if (!cancelled) setError(`${format('blankLoadFailed')}：${errorText(reason)}`)
          })
        return () => { cancelled = true }
      }, [props.bookId, props.code, props.id])
      if (blank === null) {
        return h('div', { className: 'md-reader-state', role: error === '' ? 'status' : 'alert' }, error === '' ? format('loading') : error)
      }
      return h(BlankView, {
        blank,
        bookId: props.bookId,
        code: props.code,
        inline: true,
        onSaved: next => setBlank(next),
        onClose: () => {
          if (typeof props.onClose === 'function') props.onClose()
        },
      })
    }

    /**
     * The note font the user chose last. It is one global preference: notes on
     * every page and every book start with the same face.
     * @returns {string} a key of {@link NOTE_FONTS}.
     */
    function readNoteFont() {
      try {
        const raw = window.localStorage.getItem(NOTE_FONT_KEY)
        return typeof raw === 'string' && NOTE_FONTS[raw] !== undefined ? raw : 'normal'
      } catch {
        return 'normal'
      }
    }

    /**
     * Remember the note font for the next note.
     * @param {string} family - a key of {@link NOTE_FONTS}.
     * @returns {void}
     */
    function writeNoteFont(family) {
      if (typeof family !== 'string' || NOTE_FONTS[family] === undefined) return
      try {
        window.localStorage.setItem(NOTE_FONT_KEY, family)
      } catch {
        // storage unavailable: the choice lasts for this page visit
      }
    }

    /**
     * The style a new note starts with. The font is the remembered one; the rest
     * are the long-standing defaults.
     * @returns {{ fontSize: number, fontFamily: string, color: string, textAlign: string, fontWeight: string, fontStyle: string }} the style.
     */
    function defaultNoteStyle() {
      return {
        fontSize: NOTE_SIZES[0],
        fontFamily: readNoteFont(),
        color: '#1f1f1f',
        textAlign: 'left',
        fontWeight: 'normal',
        fontStyle: 'normal',
      }
    }

    /** The shape tools; each saves one `kind: 'shape'` entry per page. */
    const SHAPE_TOOLS = ['line', 'arrow', 'rect', 'ellipse', 'diamond']

    /**
     * The ink gestures both panes share: one freehand stroke and the eraser
     * sweep. Text boxes, shapes, selection and masks keep their own per-pane
     * logic for now; the raw pointer → points conversion and the commit call are
     * injected so the reader's plane-aware measurement and the preview's page
     * box both fit.
     * @param {{ tool: string, strokesRef: object, draftRef: object, erasing: object,
     *   saveAnnots: Function, setDraftStroke: Function, hitTest: Function,
     *   eraseHit?: Function, color: string, width: number, smooth?: boolean,
     *   sample?: Function }} options - the gesture environment.
     * @returns {{ down: Function, move: Function, up: Function }} the gestures.
     */
    function createInkGestures(options) {
      const { strokesRef, draftRef, erasing, saveAnnots, setDraftStroke, hitTest } = options
      const tool = options.tool
      const sample = typeof options.sample === 'function' ? options.sample : (_event, point) => point
      const shapeTools = Array.isArray(options.shapeTools) ? options.shapeTools : []
      const shapeRef = options.shapeDraftRef === undefined ? null : options.shapeDraftRef
      const setShapeDraft = typeof options.setShapeDraft === 'function' ? options.setShapeDraft : null
      // A highlighter is stored like any stroke plus one extra field; keeping it
      // optional means every old stroke still renders at full opacity.
      const opacity = Number.isFinite(options.opacity) ? options.opacity : undefined
      // A marker keeps one even width: drop the per-point pressure the reader's
      // sampler attaches, or the committed band would thin out segment by segment.
      const flat = options.flat === true
      // The eraser wipes exactly what its pad covers, so it gets its own reach;
      // a selection press keeps the wider slack `hitTest` carries.
      const eraseHit = typeof options.eraseHit === 'function' ? options.eraseHit : hitTest
      const eraseAt = point => saveAnnots(strokesRef.current.filter(entry => !eraseHit(entry, point)))
      return {
        /**
         * @param {MouseEvent} event - pointer event.
         * @param {[number, number]} point - the point on the page.
         * @returns {boolean} whether the gesture consumed the press.
         */
        down(event, point) {
          if (tool === 'erase') {
            erasing.current = true
            eraseAt(point)
            return true
          }
          if (shapeTools.includes(tool) && shapeRef !== null && setShapeDraft !== null) {
            shapeRef.current = {
              shape: tool,
              x0: point[0], y0: point[1],
              x1: point[0], y1: point[1],
              color: options.color,
              width: options.width,
            }
            setShapeDraft(shapeRef.current)
            return true
          }
          if (tool !== 'pen') return false
          draftRef.current = {
            kind: 'stroke',
            points: [sample(event, point)],
            color: options.color,
            width: options.width,
            ...(opacity === undefined ? {} : { opacity }),
          }
          setDraftStroke(draftRef.current)
          return true
        },
        /**
         * @param {MouseEvent} event - pointer event.
         * @param {[number, number]} point - the point on the page.
         * @returns {boolean} whether the gesture consumed the move.
         */
        move(event, point) {
          if (tool === 'erase' && erasing.current) {
            eraseAt(point)
            return true
          }
          if (shapeRef !== null && shapeRef.current !== null && setShapeDraft !== null) {
            shapeRef.current = { ...shapeRef.current, x1: point[0], y1: point[1] }
            setShapeDraft(shapeRef.current)
            return true
          }
          const current = draftRef.current
          if (current === null) return false
          const next = sample(event, point)
          const last = current.points[current.points.length - 1]
          if (last !== undefined && Math.hypot(next[0] - last[0], next[1] - last[1]) < 0.0025) return true
          draftRef.current = { ...current, points: [...current.points, next] }
          setDraftStroke(draftRef.current)
          return true
        },
        /**
         * @returns {boolean} whether anything was in progress.
         */
        up() {
          const wasErasing = erasing.current
          erasing.current = false
          if (shapeRef !== null && shapeRef.current !== null && setShapeDraft !== null) {
            const draft = shapeRef.current
            shapeRef.current = null
            setShapeDraft(null)
            const x = Math.min(draft.x0, draft.x1)
            const y = Math.min(draft.y0, draft.y1)
            const w = Math.abs(draft.x1 - draft.x0)
            const h = Math.abs(draft.y1 - draft.y0)
            if (w > 0.008 || h > 0.008) {
              // The page aspect (height / width) is stored with the shape so a
              // later rotation can be drawn as a rigid rotation instead of a
              // shear inside the stretched 1x1 mark layer.
              const ratio = typeof options.aspect === 'function' ? options.aspect() : 0
              const entry = {
                kind: 'shape',
                shape: draft.shape,
                x, y, w, h,
                x0: draft.x0, y0: draft.y0, x1: draft.x1, y1: draft.y1,
                color: draft.color,
                width: draft.width,
                seed: Math.floor(Math.random() * 2147483647),
                ...(Number.isFinite(ratio) && ratio > 0 ? { ratio } : {}),
              }
              const index = strokesRef.current.length
              saveAnnots([...strokesRef.current, entry])              // A shape is created already selected, so its handles (corners,
              // rotate) are visible the moment the pointer lifts instead of
              // hiding until the select tool is picked.
              if (typeof options.onShape === 'function') options.onShape({ index, entry })
            }
            return true
          }
          const current = draftRef.current
          if (current === null) return wasErasing
          draftRef.current = null
          setDraftStroke(null)
          const points = options.smooth === true ? smoothStroke(current.points) : current.points
          const committed = flat ? points.map(point => [point[0], point[1]]) : points
          if (committed.length > 1) saveAnnots([...strokesRef.current, { ...current, points: committed }])
          return true
        },
      }
    }

export {
  BLANK_HISTORY_LIMIT,
  ChapterBlanks,
  BlankCards,
  BlankPane,
  BlankPicker,
  BlankSideTitle,
  BlankSideView,
  BlankView,
  readNoteFont,
  writeNoteFont,
  defaultNoteStyle,
  SHAPE_TOOLS,
  createInkGestures,
}
