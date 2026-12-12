/**
 * The reusable colour field: an HSV wheel, a brightness slider, hex and RGB
 * inputs, quick swatches and a clear button.
 *
 * The wheel is a canvas so it needs no colour-picker dependency and works in
 * the plugin's strict-CSP page; the inputs are the keyboard path (the canvas
 * also answers the arrow keys). Any surface that needs "pick a colour" renders
 * this one component instead of growing its own picker.
 * @module dsh-pdf-workbench/client/shared/color-field
 */

import { clampColorNumber, hexToHsv, hexToRgb, hsvToHex, hsvToRgb, normalizeHex, rgbToHex } from './color.js'
import { format } from './locale.js'
import { KitButton, KitInput } from './kit.js'
import { h, useEffect, useRef, useState } from './react.js'

    /** The wheel's pixel size; CSS may scale it down. */
    const COLOR_WHEEL_SIZE = 160
    /** The colour the wheel starts from when the surface has none yet. */
    const COLOR_FIELD_SEED = '#3b82f6'

    /**
     * Paint the HSV disc into a canvas: hue around the circle, saturation from
     * the centre, full value everywhere.
     * @param {HTMLCanvasElement} canvas - a canvas with width/height set.
     * @returns {void}
     */
    function paintColorWheel(canvas) {
      const context = canvas.getContext('2d')
      if (context === null || typeof context.createImageData !== 'function') return
      const size = canvas.width
      const radius = size / 2
      const image = context.createImageData(size, size)
      for (let y = 0; y < size; y += 1) {
        for (let x = 0; x < size; x += 1) {
          const offset = (y * size + x) * 4
          const dx = x - radius + 0.5
          const dy = y - radius + 0.5
          const distance = Math.sqrt(dx * dx + dy * dy)
          if (distance > radius) {
            image.data[offset + 3] = 0
            continue
          }
          const hue = (Math.atan2(dy, dx) * 180) / Math.PI
          const rgb = hsvToRgb(hue, Math.min(1, distance / radius), 1)
          image.data[offset] = rgb.r
          image.data[offset + 1] = rgb.g
          image.data[offset + 2] = rgb.b
          image.data[offset + 3] = 255
        }
      }
      context.putImageData(image, 0, 0)
    }

    /**
     * Ring the currently picked spot on the wheel.
     * @param {CanvasRenderingContext2D} context - the wheel's context.
     * @param {number} size - canvas width in pixels.
     * @param {{ h: number, s: number }} hsv - current hue and saturation.
     * @returns {void}
     */
    function paintColorMarker(context, size, hsv) {
      const radius = size / 2
      const angle = (hsv.h * Math.PI) / 180
      const x = radius + Math.cos(angle) * radius * hsv.s
      const y = radius + Math.sin(angle) * radius * hsv.s
      for (const [width, colour] of /** @type {Array<[number, string]>} */ ([[3, 'rgba(255, 255, 255, .95)'], [1, 'rgba(0, 0, 0, .8)']])) {
        context.beginPath()
        context.arc(x, y, 6, 0, Math.PI * 2)
        context.strokeStyle = colour
        context.lineWidth = width
        context.stroke()
      }
    }

    /**
     * The shared colour picker.
     * @param {object} props - the field's state.
     * @param {string} [props.value] - the chosen hex colour; '' means "no custom colour yet".
     * @param {Function} props.onChange - receives a `#rrggbb` colour on every pick.
     * @param {Function} [props.onClear] - renders a clear button when given.
     * @param {Array<{ id: string, color: string, label: string }>} [props.presets] - quick swatches.
     * @param {string} [props.label] - accessible name for the field group.
     * @param {string} [props.className] - extra class names.
     * @returns {import('react').ReactElement} the field.
     */
    function ColorField(props) {
      const initial = normalizeHex(props.value) === '' ? COLOR_FIELD_SEED : normalizeHex(props.value)
      const [hsv, setHsv] = useState(() => hexToHsv(initial) ?? { h: 217, s: .71, v: .96 })
      const [hexText, setHexText] = useState(initial)
      const canvasRef = useRef(null)
      const baseRef = useRef(null)
      const dragRef = useRef(false)
      // The last colour this field produced. A parent echoing it back must not
      // overwrite the hue the user is currently dragging.
      const lastEmitRef = useRef(initial)

      useEffect(() => {
        const incoming = normalizeHex(props.value)
        if (incoming === '') {
          setHexText('')
          return
        }
        setHexText(incoming)
        if (incoming === lastEmitRef.current) return
        const next = hexToHsv(incoming)
        if (next !== null) setHsv(next)
      }, [props.value])

      useEffect(() => {
        const canvas = canvasRef.current
        if (canvas === null || typeof canvas.getContext !== 'function') return
        const context = canvas.getContext('2d')
        if (context === null) return
        if (baseRef.current === null) {
          if (typeof document === 'undefined' || typeof document.createElement !== 'function') return
          const base = document.createElement('canvas')
          base.width = canvas.width
          base.height = canvas.height
          paintColorWheel(base)
          baseRef.current = base
        }
        context.clearRect(0, 0, canvas.width, canvas.height)
        context.drawImage(baseRef.current, 0, 0)
        paintColorMarker(context, canvas.width, hsv)
      }, [hsv])

      const emit = hex => {
        const normalized = normalizeHex(hex)
        if (normalized === '') return
        lastEmitRef.current = normalized
        setHexText(normalized)
        if (typeof props.onChange === 'function') props.onChange(normalized)
      }

      const applyHsv = next => {
        const normalized = {
          h: (((next.h % 360) + 360) % 360),
          s: clampColorNumber(next.s, 0, 1),
          v: clampColorNumber(next.v, 0, 1),
        }
        setHsv(normalized)
        emit(hsvToHex(normalized.h, normalized.s, normalized.v))
      }

      const pickFromPointer = event => {
        const canvas = canvasRef.current
        if (canvas === null || typeof canvas.getBoundingClientRect !== 'function') return
        const rect = canvas.getBoundingClientRect()
        if (rect.width === 0 || rect.height === 0) return
        const x = ((event.clientX - rect.left) / rect.width) * canvas.width
        const y = ((event.clientY - rect.top) / rect.height) * canvas.height
        const radius = canvas.width / 2
        const dx = x - radius
        const dy = y - radius
        const saturation = Math.min(1, Math.sqrt(dx * dx + dy * dy) / radius)
        applyHsv({ h: (Math.atan2(dy, dx) * 180) / Math.PI, s: saturation, v: hsv.v })
      }

      const stopDrag = event => {
        dragRef.current = false
        if (event !== undefined && typeof event.currentTarget.releasePointerCapture === 'function'
          && typeof event.pointerId === 'number') {
          try {
            event.currentTarget.releasePointerCapture(event.pointerId)
          } catch {
            // the pointer was never captured
          }
        }
      }

      const rgb = hexToRgb(hsvToHex(hsv.h, hsv.s, hsv.v)) ?? { r: 0, g: 0, b: 0 }
      const currentHex = hsvToHex(hsv.h, hsv.s, hsv.v)
      const presets = Array.isArray(props.presets) ? props.presets : []
      const label = typeof props.label === 'string' && props.label !== '' ? props.label : format('colorFieldLabel')
      // Read once: the `typeof` guard below narrows this const, not a
      // `props.onClear` read inside the button's click closure.
      const onClear = props.onClear

      const channelRow = (name, channel, value) => h('label', { className: 'md-color-channel' },
        h('span', { className: 'md-color-channel-name' }, name),
        h(KitInput, {
          type: 'number',
          className: 'md-color-number',
          value: String(value),
          min: 0,
          max: 255,
          'aria-label': `${label} ${name}`,
          onChange: text => {
            const next = { ...rgb, [channel]: Math.round(clampColorNumber(text, 0, 255)) }
            const nextHsv = hexToHsv(rgbToHex(next.r, next.g, next.b))
            if (nextHsv !== null) applyHsv(nextHsv)
          },
        }))

      return h('div', { className: `md-color-field${typeof props.className === 'string' ? ` ${props.className}` : ''}` },
        h('div', { className: 'md-color-field-top' },
          h('canvas', {
            ref: canvasRef,
            className: 'md-color-wheel',
            width: COLOR_WHEEL_SIZE,
            height: COLOR_WHEEL_SIZE,
            role: 'slider',
            tabIndex: 0,
            'aria-label': format('colorFieldWheel'),
            'aria-valuemin': 0,
            'aria-valuemax': 360,
            'aria-valuenow': Math.round(hsv.h),
            'aria-valuetext': currentHex,
            onPointerDown: event => {
              dragRef.current = true
              if (typeof event.currentTarget.setPointerCapture === 'function'
                && typeof event.pointerId === 'number') {
                try {
                  event.currentTarget.setPointerCapture(event.pointerId)
                } catch {
                  // capture is an optimisation, the drag still tracks
                }
              }
              pickFromPointer(event)
            },
            onPointerMove: event => {
              if (dragRef.current) pickFromPointer(event)
            },
            onPointerUp: stopDrag,
            onPointerCancel: stopDrag,
            onKeyDown: event => {
              const step = event.shiftKey ? 10 : 2
              if (event.key === 'ArrowLeft') applyHsv({ ...hsv, h: hsv.h - step })
              else if (event.key === 'ArrowRight') applyHsv({ ...hsv, h: hsv.h + step })
              else if (event.key === 'ArrowUp') applyHsv({ ...hsv, s: hsv.s + step / 100 })
              else if (event.key === 'ArrowDown') applyHsv({ ...hsv, s: hsv.s - step / 100 })
              else if (event.key === 'Home') emit(COLOR_FIELD_SEED)
              else return
              event.preventDefault()
            },
          }),
          h('div', { className: 'md-color-field-side' },
            h('div', { className: 'md-color-preview', style: { background: currentHex }, 'aria-hidden': true }),
            h('label', { className: 'md-color-slider' },
              h('span', null, format('colorFieldBrightness')),
              h('input', {
                type: 'range',
                min: 0,
                max: 100,
                step: 1,
                value: String(Math.round(hsv.v * 100)),
                'aria-label': format('colorFieldBrightness'),
                onChange: event => applyHsv({ ...hsv, v: clampColorNumber(event.target.value, 0, 100) / 100 }),
              })),
            h('label', { className: 'md-color-hex' },
              h('span', null, format('colorFieldHex')),
              h(KitInput, {
                className: 'md-settings-input md-color-hex-input',
                value: hexText,
                maxLength: 7,
                placeholder: '#rrggbb',
                'aria-label': format('colorFieldHex'),
                onChange: text => {
                  setHexText(text)
                  const normalized = normalizeHex(text)
                  if (normalized === '') return
                  const nextHsv = hexToHsv(normalized)
                  if (nextHsv !== null) applyHsv(nextHsv)
                },
                onBlur: () => setHexText(currentHex),
              }))
          )
        ),
        h('div', { className: 'md-color-rgb' },
          channelRow('R', 'r', rgb.r),
          channelRow('G', 'g', rgb.g),
          channelRow('B', 'b', rgb.b)),
        presets.length === 0
          ? null
          : h('div', { className: 'md-color-presets', role: 'group', 'aria-label': format('colorFieldPresets') },
            presets.map(item => h('button', {
              key: item.id,
              type: 'button',
              className: 'md-color-swatch',
              style: { background: item.color },
              title: item.label,
              'aria-label': item.label,
              'aria-pressed': normalizeHex(item.color) !== '' && normalizeHex(item.color) === normalizeHex(hsvToHex(hsv.h, hsv.s, hsv.v)) ? 'true' : 'false',
              onClick: () => {
                const next = hexToHsv(item.color)
                if (next !== null) applyHsv(next)
              },
            }))),
        typeof onClear === 'function'
          ? h('div', { className: 'md-color-field-foot' },
            h(KitButton, {
              type: 'button',
              className: 'md-btn md-btn-small md-btn-ghost',
              onClick: () => {
                setHexText('')
                onClear()
              },
            }, format('colorFieldClear')))
          : null)
    }

export {
  COLOR_FIELD_SEED,
  COLOR_WHEEL_SIZE,
  ColorField,
  paintColorWheel,
}
