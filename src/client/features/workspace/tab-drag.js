/**
 * Drag-to-reorder for the workspace tab strips (T-20261211-01).
 *
 * Both strips — the 100% reader's `WorkspaceTabs` and the split's
 * `PaneTabStrip` — render the same tab block (`TabItem`) and reorder it with
 * the same rules: a press on a tab arms a possible drag, a 4px move turns it
 * into one, a window `pointermove` picks the insertion slot from the shown
 * tabs' midpoints, and releasing calls the store once. `moveTab` in
 * `features/workspace/layout.js` is the only writer, so the strip stays a view
 * of `pdfdesk:workspace`; the drag itself never dispatches.
 *
 * Only the *shown* tabs are measured. The single layout hides `blank`/`chat`
 * tabs, so the last insertion slot is resolved from the last shown tab's
 * storage index, never from `tabs.length`.
 *
 * Nothing here touches the DOM at import time: the listeners live in the
 * pointer callback, and the effect removes whatever a drag left behind.
 * @module dsh-pdf-workbench/client/features/workspace/tab-drag
 */

import { format } from '../../shared/locale.js'
import { h, useCallback, useEffect, useRef, useState } from '../../shared/react.js'

    /** How far the pointer must travel before a press becomes a drag. */
    const DRAG_THRESHOLD = 4

    /** Selectors a press must not drag: the close `×` and the add buttons. */
    const NOT_DRAGGABLE = '.md-workspace-tab-close, .md-pane-add, .md-workspace-add'

    /**
     * The insertion slot under a pointer: the first shown tab whose midpoint is
     * right of the pointer, or the end once the pointer is past every midpoint.
     * @param {Array<{ left: number, width: number }>} rects - shown tabs, in visual order.
     * @param {number} clientX - the pointer.
     * @returns {number} 0..rects.length (0 = before the first tab, length = after the last).
     */
    function dropSlotAt(rects, clientX) {
      const list = Array.isArray(rects) ? rects : []
      for (let index = 0; index < list.length; index += 1) {
        const rect = list[index]
        if (rect === null || typeof rect !== 'object') continue
        const left = Number(rect.left)
        const width = Number(rect.width)
        if (!Number.isFinite(left) || !Number.isFinite(width)) continue
        if (clientX < left + width / 2) return index
      }
      return list.length
    }

    /**
     * The storage move behind a drop.
     *
     * `shown` carries each visible tab's storage index in visual order; `slot`
     * is an insertion point among those visible tabs. The returned `to` is the
     * index in the array *after* the dragged tab was removed, because `moveTab`
     * splices the source out first and then inserts at `to`.
     *
     * A slot on either side of the dragged tab changes nothing (`null`). The
     * insertion point is the storage index of the tab at the slot — the last
     * shown index plus one at the end — minus one when the move goes forward.
     * A hidden tab between two visible ones is not touched: the visible order
     * is what the user dragged.
     * @param {Array<{ index: number }>} shown - visible tabs with storage indices.
     * @param {number} slot - insertion slot among the visible tabs.
     * @param {number} from - the dragged tab's storage index.
     * @returns {{ from: number, to: number } | null} the move, or null for a no-op.
     */
    function tabMoveTarget(shown, slot, from) {
      const list = Array.isArray(shown) ? shown : []
      let fromPos = -1
      for (let index = 0; index < list.length; index += 1) {
        const entry = list[index]
        if (entry !== null && typeof entry === 'object' && entry.index === from) {
          fromPos = index
          break
        }
      }
      if (fromPos < 0) return null
      if (!Number.isInteger(slot)) return null
      const wanted = Math.min(Math.max(0, slot), list.length)
      if (wanted === fromPos || wanted === fromPos + 1) return null
      const before = wanted < list.length ? list[wanted].index : list[list.length - 1].index + 1
      if (!Number.isInteger(before)) return null
      const to = before > from ? before - 1 : before
      if (!Number.isInteger(to) || to < 0 || to === from) return null
      return { from, to }
    }

    /**
     * The pointer-drag state of one strip.
     *
     * The press is recorded on the strip root; the move/up/cancel listeners go
     * on `window`, so a pointer that leaves the strip still ends the drag. The
     * 4px threshold keeps a plain click a click, and a click that follows a
     * drag is swallowed once by `consumeClick`.
     * @param {{
     *   items: Array<{ tab: object, index: number }>,
     *   onMove: Function | null,
     *   enabled?: boolean,
     * }} options - the shown tabs, the store move and whether a press may drag.
     * @returns {{
     *   rootProps: object,
     *   draggingIndex: number,
     *   dropAt: Function,
     *   consumeClick: Function,
     * }} the root props, the dragged storage index, the per-position marker and the click guard.
     */
    function useTabDrag(options) {
      const settings = options !== null && typeof options === 'object' ? options : {}
      const items = Array.isArray(settings.items) ? settings.items : []
      const enabled = settings.enabled !== false && items.length > 1
      const onMove = typeof settings.onMove === 'function' ? settings.onMove : null
      const rootRef = useRef(null)
      const dragRef = useRef(null)
      const cleanupRef = useRef(null)
      const suppressClickRef = useRef(false)
      const onMoveRef = useRef(onMove)
      const [drag, setDrag] = useState(null)
      useEffect(() => { onMoveRef.current = onMove })
      useEffect(() => () => {
        if (cleanupRef.current !== null) cleanupRef.current()
      }, [])

      /** Measure the shown tabs in visual order. */
      const measure = () => {
        const root = rootRef.current
        const rects = []
        if (root === null || root === undefined || typeof root.querySelectorAll !== 'function') return rects
        for (const node of root.querySelectorAll('[data-tab-index]')) {
          if (node === null || node === undefined || typeof node.getAttribute !== 'function') continue
          const raw = node.getAttribute('data-tab-index')
          if (typeof raw !== 'string' || raw === '') continue
          const index = Number(raw)
          if (!Number.isInteger(index)) continue
          const box = typeof node.getBoundingClientRect === 'function' ? node.getBoundingClientRect() : null
          if (box === null || box === undefined) continue
          rects.push({ index, left: box.left, width: box.width })
        }
        return rects
      }

      const onPointerDown = event => {
        if (!enabled || onMove === null) return
        if (event === null || event === undefined) return
        if (event.button !== undefined && event.button !== 0) return
        const target = event.target
        if (target === null || target === undefined || typeof target.closest !== 'function') return
        // The close `×` and every add button keep their own click; the pane's
        // `＋` sits inside the strip, so this is not only about the tab block.
        if (target.closest(NOT_DRAGGABLE) !== null) return
        const node = target.closest('[data-tab-index]')
        if (node === null || typeof node.getAttribute !== 'function') return
        const raw = node.getAttribute('data-tab-index')
        if (typeof raw !== 'string' || raw === '') return
        const from = Number(raw)
        if (!Number.isInteger(from)) return
        if (cleanupRef.current !== null) cleanupRef.current()
        const moving = {
          from,
          pointerId: event.pointerId,
          startX: Number(event.clientX),
          startY: Number(event.clientY),
          active: false,
          key: '',
        }
        dragRef.current = moving
        const previous = { userSelect: '', cursor: '' }
        const publish = (slot, rects) => {
          const result = tabMoveTarget(rects, slot, moving.from)
          const key = `${result === null ? 'x' : slot}|${rects.length}`
          if (key === moving.key) return
          moving.key = key
          setDrag({ from: moving.from, slot: result === null ? -1 : slot, count: rects.length })
        }
        const onPointerMove = move => {
          if (dragRef.current !== moving) return
          if (!moving.active) {
            const dx = Math.abs(Number(move.clientX) - moving.startX)
            const dy = Math.abs(Number(move.clientY) - moving.startY)
            if (!(dx >= DRAG_THRESHOLD || dy >= DRAG_THRESHOLD)) return
            moving.active = true
            suppressClickRef.current = true
            const body = document.body
            if (body !== null && body !== undefined) {
              previous.userSelect = body.style.userSelect
              previous.cursor = body.style.cursor
              body.style.userSelect = 'none'
              body.style.cursor = 'grabbing'
            }
            // Capture on the strip root: a release outside the window still
            // arrives, so the drag can never leave a tab dimmed forever.
            const root = rootRef.current
            if (root !== null && root !== undefined && typeof root.setPointerCapture === 'function') {
              try { root.setPointerCapture(moving.pointerId) } catch { /* pointer already gone */ }
            }
          }
          // Keep the browser from starting a text selection while the pointer
          // travels. It does not affect the window listeners or the pointer id.
          if (typeof move.preventDefault === 'function') move.preventDefault()
          const rects = measure()
          publish(dropSlotAt(rects, Number(move.clientX)), rects)
        }
        const onPointerUp = up => {
          if (dragRef.current !== moving) return
          stop()
          if (!moving.active) {
            setDrag(null)
            return
          }
          // The click fires right after pointer-up; hold the guard for this one
          // tick, then let the next ordinary click through even if the drag
          // ended outside the button and no click arrived (shelf's rule).
          window.setTimeout(() => { suppressClickRef.current = false }, 0)
          const rects = measure()
          const result = tabMoveTarget(rects, dropSlotAt(rects, Number(up.clientX)), moving.from)
          setDrag(null)
          if (result !== null && typeof onMoveRef.current === 'function') onMoveRef.current(result.from, result.to)
        }
        const onPointerCancel = () => {
          if (dragRef.current !== moving) return
          stop()
          suppressClickRef.current = false
          setDrag(null)
        }
        const stop = () => {
          window.removeEventListener('pointermove', onPointerMove)
          window.removeEventListener('pointerup', onPointerUp)
          window.removeEventListener('pointercancel', onPointerCancel)
          const root = rootRef.current
          if (root !== null && root !== undefined && typeof root.releasePointerCapture === 'function') {
            try { root.releasePointerCapture(moving.pointerId) } catch { /* already released */ }
          }
          const body = document.body
          if (body !== null && body !== undefined) {
            body.style.userSelect = previous.userSelect
            body.style.cursor = previous.cursor
          }
          dragRef.current = null
          cleanupRef.current = null
        }
        cleanupRef.current = stop
        window.addEventListener('pointermove', onPointerMove)
        window.addEventListener('pointerup', onPointerUp)
        window.addEventListener('pointercancel', onPointerCancel)
      }

      /**
       * Whether this click belongs to the drag that just ended, and has to be
       * swallowed before the tab's own handler runs.
       * @returns {boolean} true when the click is the drag's tail.
       */
      const consumeClick = useCallback(() => {
        if (!suppressClickRef.current) return false
        suppressClickRef.current = false
        return true
      }, [])

      /**
       * The drop marker of one rendered position: the line sits on the edge the
       * tab would snap to. Nothing is drawn when the drop changes nothing.
       * @param {number} position - the tab's position among the shown tabs.
       * @returns {string|undefined} 'before', 'after' or undefined.
       */
      const dropAt = position => {
        if (drag === null || drag.slot < 0) return undefined
        if (position === drag.slot) return 'before'
        if (drag.slot === drag.count && position === drag.count - 1) return 'after'
        return undefined
      }

      return {
        rootProps: { ref: rootRef, onPointerDown },
        draggingIndex: drag === null ? -1 : drag.from,
        dropAt,
        consumeClick,
      }
    }

    /**
     * One tab block, shared by both strips: the label button and the close `×`.
     * The strips own the behaviour (which document a click opens, how a close
     * closes, when a click is the tail of a drag); this component owns the
     * markup, so the 100% strip and the split strips cannot drift apart.
     * @param {{
     *   label: string, index: number, active: boolean,
     *   dragging?: boolean, drop?: string, onActivate: Function, onClose: Function,
     * }} props - the tab's words, place and verbs.
     * @returns {import('react').ReactElement} the tab block.
     */
    function TabItem(props) {
      const label = typeof props.label === 'string' ? props.label : ''
      const active = props.active === true
      const drop = props.drop === 'before' || props.drop === 'after' ? props.drop : undefined
      return h('div', {
        className: 'md-workspace-tab',
        'data-on': active ? 'true' : 'false',
        'data-tab-index': String(props.index),
        'data-dragging': props.dragging === true ? 'true' : undefined,
        'data-drop': drop,
      },
        h('button', {
          type: 'button',
          role: 'tab',
          className: 'md-workspace-tab-label',
          title: label,
          'aria-selected': active ? 'true' : 'false',
          'data-on': active ? 'true' : 'false',
          onClick: props.onActivate,
        }, label),
        h('button', {
          type: 'button',
          className: 'md-workspace-tab-close',
          title: format('workspaceTabClose'),
          'aria-label': `${format('workspaceTabClose')}：${label}`,
          onClick: props.onClose,
        }, '×'))
    }

export {
  DRAG_THRESHOLD,
  dropSlotAt,
  tabMoveTarget,
  useTabDrag,
  TabItem,
}
