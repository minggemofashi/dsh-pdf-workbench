/**
 * The handwriting pressure tester: draw a stroke and see what the pen reports
 * before trusting it on a page.
 *
 * Pointer-pressure support differs per device and OS, so the settings' ink tab
 * shows raw samples instead of pretending a fixed width is "pressure".
 * @module dsh-pdf-workbench/client/features/ink/pressure
 */

import { KitButton } from '../../shared/kit.js'
import { format } from '../../shared/locale.js'
import { h, useEffect, useRef, useState } from '../../shared/react.js'

    /**
     * A small writable pad that shows pen pressure as line width, so a user can
     * see whether their stylus reports pressure before they rely on it. It is a
     * diagnostic only: nothing is saved, uploaded, or attached to any page.
     * @returns {import('react').ReactElement} the pad.
     */
    function PressurePad() {
      const canvasRef = useRef(null)
      const stroke = useRef(null)
      const [reading, setReading] = useState(null)
      const [drawing, setDrawing] = useState(false)
      const widthOf = pressure => 2 + Math.round(pressure * 10 * 10) / 10

      // Size the bitmap to the CSS box (and the device pixel ratio), then clear
      // it: the pad is a scratch surface, not a saved drawing. A ResizeObserver
      // re-runs this when the pad is first revealed inside a closed <details>
      // fold (it starts at 0×0 there), so the first stroke is not drawn on a
      // 1×1 bitmap.
      useEffect(() => {
        const node = canvasRef.current
        if (node === null) return undefined
        const resize = () => {
          const rect = node.getBoundingClientRect()
          const dpr = Math.min(2, Math.max(1, window.devicePixelRatio || 1))
          node.width = Math.max(1, Math.floor(rect.width * dpr))
          node.height = Math.max(1, Math.floor(rect.height * dpr))
          const context = node.getContext('2d')
          if (context !== null) {
            context.setTransform(dpr, 0, 0, dpr, 0, 0)
            context.clearRect(0, 0, rect.width, rect.height)
          }
        }
        resize()
        window.addEventListener('resize', resize)
        const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(resize) : null
        if (observer !== null) observer.observe(node)
        return () => {
          window.removeEventListener('resize', resize)
          if (observer !== null) observer.disconnect()
        }
      }, [])

      const pointOf = event => {
        const node = canvasRef.current
        if (node === null) return null
        const rect = node.getBoundingClientRect()
        return { x: event.clientX - rect.left, y: event.clientY - rect.top }
      }
      // A mouse (or a pen that reports no pressure) keeps the default width; the
      // pad shows that, so "why is my line always the same" has an answer.
      const pressureOf = event => {
        const value = Number(event.pressure)
        if (event.pointerType === 'pen' && Number.isFinite(value) && value > 0) return Math.min(1, Math.max(0.05, value))
        return null
      }
      const begin = event => {
        if (event.button !== 0) return
        const point = pointOf(event)
        if (point === null) return
        event.preventDefault()
        const pressure = pressureOf(event)
        stroke.current = { point, pressure }
        setDrawing(true)
        setReading({ pressure, width: pressure === null ? widthOf(0.5) : widthOf(pressure) })
        try { event.currentTarget.setPointerCapture(event.pointerId) } catch { /* capture is a nicety */ }
      }
      const move = event => {
        const current = stroke.current
        if (current === null) return
        const point = pointOf(event)
        if (point === null) return
        event.preventDefault()
        const pressure = pressureOf(event)
        const width = pressure === null ? widthOf(0.5) : widthOf(pressure)
        const node = canvasRef.current
        const context = node === null ? null : node.getContext('2d')
        if (context !== null) {
          context.strokeStyle = '#2f6df6'
          context.lineCap = 'round'
          context.lineJoin = 'round'
          context.lineWidth = width
          context.beginPath()
          context.moveTo(current.point.x, current.point.y)
          context.lineTo(point.x, point.y)
          context.stroke()
        }
        stroke.current = { point, pressure }
        setReading({ pressure, width })
      }
      const end = () => {
        if (stroke.current === null) return
        stroke.current = null
        setDrawing(false)
      }
      const clear = () => {
        const node = canvasRef.current
        const context = node === null ? null : node.getContext('2d')
        if (node !== null && context !== null) {
          const dpr = Math.min(2, Math.max(1, window.devicePixelRatio || 1))
          context.setTransform(1, 0, 0, 1, 0, 0)
          context.clearRect(0, 0, node.width, node.height)
          // Keep the DPR mapping the next stroke expects.
          context.setTransform(dpr, 0, 0, dpr, 0, 0)
        }
        setReading(null)
      }
      return h('div', { className: 'md-pressure' },
        h('canvas', {
          className: 'md-pressure-pad',
          ref: canvasRef,
          role: 'img',
          'aria-label': format('pressurePadLabel'),
          'data-drawing': drawing ? 'true' : undefined,
          onPointerDown: begin,
          onPointerMove: move,
          onPointerUp: end,
          onPointerCancel: end,
          onPointerLeave: end,
        }),
        h('div', { className: 'md-pressure-read', role: 'status' },
          reading === null
            ? format('pressureIdle')
            : reading.pressure === null
              ? format('pressureNoPen', { width: reading.width.toFixed(1) })
              : format('pressureReading', { pressure: reading.pressure.toFixed(2), width: reading.width.toFixed(1) })
        ),
        h(KitButton, { type: 'button', className: 'md-btn md-btn-small', onClick: clear }, format('pressureClear'))
      )
    }

export {
  PressurePad,
}
