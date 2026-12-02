/**
 * Reveal boxes over the translated page: drag a rectangle to hide the original
 * text under a mask, so a reader can quiz themselves on a worked example.
 *
 * Masks are page fractions, like every other mark, and are stored per page.
 * @module dsh-pdf-workbench/client/features/reader/masks
 */

import { format } from '../../shared/locale.js'
import { h, useRef, useState } from '../../shared/react.js'
import { annotIcon } from './icons.js'
import { MASK_HANDLES } from './mask-handles.js'

    /**
     * Editable translation boxes: drag a box to move it, drag one of its eight
     * handles to resize, right-click to delete (undo puts it back). The frame is
     * a clipping wrapper so the page image is cut to the box while the handles
     * may sit on the border. All boxes paint one shared page bitmap.
     * @param {{ masks: object[], image: string, onChange: Function, onDelete: Function }} props - boxes, page image and callbacks.
     * @returns {import('react').ReactElement} the boxes.
     */
    function MaskBoxes(props) {
      const root = useRef(null)
      const drag = useRef(null)
      const [preview, setPreview] = useState(null)
      const [hover, setHover] = useState(-1)
      const [cursor, setCursor] = useState('')
      const MIN_SIZE = 0.02
      // Pixel-sized marks: hit tests in normalized space need the page size.
      const HANDLE_HIT_PX = 9
      const GRIP_HIT_PX = 22

      const rectOf = () => {
        const node = root.current
        if (node === null) return null
        const rect = node.getBoundingClientRect()
        if (rect.width === 0 || rect.height === 0) return null
        return rect
      }
      const pointOf = (event, rect) => [
        Math.min(1, Math.max(0, (event.clientX - rect.left) / rect.width)),
        Math.min(1, Math.max(0, (event.clientY - rect.top) / rect.height)),
      ]
      const handleAt = (mask, point, rect) => {
        const sx = HANDLE_HIT_PX / rect.width
        const sy = HANDLE_HIT_PX / rect.height
        const left = mask.x
        const top = mask.y
        const right = mask.x + mask.w
        const bottom = mask.y + mask.h
        const middleX = mask.x + mask.w / 2
        const middleY = mask.y + mask.h / 2
        const spots = {
          nw: [left, top],
          n: [middleX, top],
          ne: [right, top],
          e: [right, middleY],
          se: [right, bottom],
          s: [middleX, bottom],
          sw: [left, bottom],
          w: [left, middleY],
        }
        for (const position of MASK_HANDLES) {
          const spot = spots[position]
          if (Math.abs(point[0] - spot[0]) <= sx && Math.abs(point[1] - spot[1]) <= sy) return position
        }
        return ''
      }
      const gripAt = (mask, point, rect) => {
        const halfWidth = (GRIP_HIT_PX / 2) / rect.width
        const top = mask.y + 6 / rect.height
        const centre = mask.x + mask.w / 2
        return Math.abs(point[0] - centre) <= halfWidth
          && point[1] >= top && point[1] <= top + GRIP_HIT_PX / rect.height
      }
      // What is under the point: a resize handle, the move grip, or just the
      // box body. Topmost box wins, so overlapping boxes behave predictably.
      const hitAt = (point, rect, altKey) => {
        for (let index = props.masks.length - 1; index >= 0; index -= 1) {
          const mask = props.masks[index]
          const handle = handleAt(mask, point, rect)
          if (handle !== '') return { index, handle }
          if (gripAt(mask, point, rect)) return { index, handle: 'move' }
          const inside = point[0] >= mask.x && point[0] <= mask.x + mask.w
            && point[1] >= mask.y && point[1] <= mask.y + mask.h
          if (inside && altKey) return { index, handle: 'move' }
          if (inside) return { index, handle: 'body' }
        }
        return null
      }
      const clamp = mask => {
        const w = Math.max(MIN_SIZE, Math.min(1, mask.w))
        const h = Math.max(MIN_SIZE, Math.min(1, mask.h))
        return { x: Math.min(1 - w, Math.max(0, mask.x)), y: Math.min(1 - h, Math.max(0, mask.y)), w, h }
      }
      // Any press that is not on a handle/grip belongs to the page: it must not
      // be swallowed here, so the layer below can draw the next box even when
      // this box covers the whole paragraph.
      const down = event => {
        const rect = rectOf()
        if (rect === null) return
        const point = pointOf(event, rect)
        const hit = hitAt(point, rect, event.altKey === true)
        if (hit === null || hit.handle === 'body') return
        event.preventDefault()
        event.stopPropagation()
        const node = root.current
        if (node !== null && typeof node.setPointerCapture === 'function') {
          try { node.setPointerCapture(event.pointerId) } catch { /* not supported */ }
        }
        const base = props.masks[hit.index]
        if (base === undefined) return
        drag.current = { index: hit.index, handle: hit.handle, startMask: { ...base }, start: point, latest: { ...base } }
        setPreview({ index: hit.index, mask: { ...base } })
      }
      const move = event => {
        const rect = rectOf()
        if (rect === null) return
        const point = pointOf(event, rect)
        const state = drag.current
        if (state === null) {
          const hit = hitAt(point, rect, false)
          const next = hit === null ? -1 : hit.index
          setHover(current => (current === next ? current : next))
          const nextCursor = hit === null ? '' : ({ nw: 'nwse-resize', se: 'nwse-resize', ne: 'nesw-resize', sw: 'nesw-resize', n: 'ns-resize', s: 'ns-resize', e: 'ew-resize', w: 'ew-resize', move: 'move', body: 'crosshair' })[hit.handle] ?? ''
          setCursor(current => (current === nextCursor ? current : nextCursor))
          return
        }
        event.preventDefault()
        event.stopPropagation()
        const dx = point[0] - state.start[0]
        const dy = point[1] - state.start[1]
        const base = state.startMask
        let next
        if (state.handle === 'move') {
          next = { x: base.x + dx, y: base.y + dy, w: base.w, h: base.h }
        } else {
          let left = base.x
          let top = base.y
          let right = base.x + base.w
          let bottom = base.y + base.h
          if (state.handle.includes('w')) left = Math.min(right - MIN_SIZE, base.x + dx)
          if (state.handle.includes('e')) right = Math.max(left + MIN_SIZE, base.x + base.w + dx)
          if (state.handle.includes('n')) top = Math.min(bottom - MIN_SIZE, base.y + dy)
          if (state.handle.includes('s')) bottom = Math.max(top + MIN_SIZE, base.y + base.h + dy)
          next = { x: left, y: top, w: right - left, h: bottom - top }
        }
        state.latest = clamp(next)
        setPreview({ index: state.index, mask: state.latest })
      }
      const end = event => {
        const state = drag.current
        if (state === null) return
        drag.current = null
        const node = root.current
        if (node !== null && typeof node.releasePointerCapture === 'function') {
          try { node.releasePointerCapture(event.pointerId) } catch { /* already gone */ }
        }
        const latest = state.latest
        const base = state.startMask
        setPreview(null)
        if (Math.abs(latest.x - base.x) < 0.002 && Math.abs(latest.y - base.y) < 0.002
          && Math.abs(latest.w - base.w) < 0.002 && Math.abs(latest.h - base.h) < 0.002) return
        props.onChange(state.index, latest)
      }
      const menu = event => {
        const rect = rectOf()
        if (rect === null) return
        const point = pointOf(event, rect)
        const hit = hitAt(point, rect, false)
        if (hit === null) return
        event.preventDefault()
        event.stopPropagation()
        props.onDelete(hit.index)
      }

      return h('div', {
        className: 'md-mask-boxes',
        ref: root,
        style: cursor === '' ? undefined : { cursor },
        title: hover >= 0 ? format('maskBoxHint') : undefined,
        onPointerDown: down,
        onPointerMove: move,
        onPointerUp: end,
        onPointerCancel: end,
        onPointerLeave: () => {
          setHover(-1)
          setCursor('')
        },
        onContextMenu: menu,
      },
        props.masks.map((mask, index) => {
          const shown = preview !== null && preview.index === index ? preview.mask : mask
          const active = drag.current !== null && drag.current.index === index
          const marked = active || hover === index
          return h('div', {
            key: index,
            className: `md-mask${active ? ' md-mask-active' : ''}`,
            'data-hover': marked ? 'true' : undefined,
            style: {
              left: `${shown.x * 100}%`,
              top: `${shown.y * 100}%`,
              width: `${shown.w * 100}%`,
              height: `${shown.h * 100}%`,
            },
          },
            h('div', { className: 'md-mask-clip' },
              props.image === '' || shown.w <= 0 || shown.h <= 0
                ? null
                : h('div', {
                  className: 'md-mask-page-image',
                  style: {
                    position: 'absolute',
                    left: `${-(shown.x / shown.w) * 100}%`,
                    top: `${-(shown.y / shown.h) * 100}%`,
                    width: `${100 / shown.w}%`,
                    height: `${100 / shown.h}%`,
                    maxWidth: 'none',
                    backgroundImage: `url("${props.image}")`,
                    backgroundSize: '100% 100%',
                    backgroundRepeat: 'no-repeat',
                  },
                })),
            h('span', { className: 'md-mask-grip', 'aria-hidden': true }, annotIcon('M12 3v18M3 12h18M9 6l3-3 3 3M9 18l3 3 3-3M6 9l-3 3 3 3M18 9l3 3-3 3')),
            MASK_HANDLES.map(position => h('span', {
              key: position,
              className: `md-mask-handle md-mask-handle-${position}`,
              'aria-hidden': true,
            }))
          )
        })
      )
    }

export {
  MaskBoxes,
}
