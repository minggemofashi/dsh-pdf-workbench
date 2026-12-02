/**
 * Ink style rails: the pen / highlight / note palettes, the small style
 * controls the reader's note tools open, and the two text-entry surfaces they
 * edit (the note editor and a bilingual column's ink).
 * @module dsh-pdf-workbench/client/features/ink/controls
 */

import React from 'react'
import { createPortal } from 'react-dom'
import { InkMarks, MONO_DARK, MONO_LIGHT, NOTE_FONTS, hexLuminance, normalizeHex, paperInkColor } from './marks.js'
import { ColorField } from '../../shared/color-field.js'
import { inkHit, inkPointOf, inkStrokeHits, noteBox } from '../../shared/geometry.js'
import { KitButton } from '../../shared/kit.js'
import { format } from '../../shared/locale.js'
import { usePaperInvert } from '../../shared/paper.js'
import { h, useEffect, useLayoutEffect, useRef, useState } from '../../shared/react.js'
import { CUSTOM_COLORS_KEY } from '../../shared/storage-keys.js'

    /** The four text sizes, in screen pixels (the note keeps its size at any zoom). */
    const NOTE_SIZES = [14, 18, 22, 28]

    /** The note colours offered in the in-place editor. */
    const NOTE_COLORS = ['#1f1f1f', '#c0392b', '#2f6df6', '#1e8a4c', '#d9820b']

    /** The coloured pen inks; the mono swatch is resolved separately. */
    const PEN_COLORS = ['#e0554a', '#2f6df6', '#2ecc71']

    /** The one swatch that flips with the paper mode. */
    function monoInk(inverted) {
      return inverted ? MONO_LIGHT : MONO_DARK
    }

    /** True when a stored colour is the mono ink (old black or old/new white). */
    function isMonoInk(color) {
      const hex = normalizeHex(color)
      if (hex === null) return false
      const luminance = hexLuminance(hex)
      return luminance < 0.12 || luminance > 0.9
    }

    /** The pen colours, with the mono swatch resolved for the current paper. */
    function penPalette(inverted) {
      return [monoInk(inverted), ...PEN_COLORS]
    }

    /** The note colours, with the mono swatch resolved for the current paper. */
    function notePalette(inverted) {
      return [monoInk(inverted), ...NOTE_COLORS.slice(1)]
    }

    /**
     * The highlighter: a thick, translucent marker for marking a whole line.
     * Its opacity is fixed so a highlight reads as one even band; its width is
     * adjustable because page density and zoom differ, and its four inks are a
     * separate short list from the pen's colours.
     */
    const HIGHLIGHT_COLORS = ['#f2c94c', '#7ed492', '#f49ac2', '#79b8f3']

    const HIGHLIGHT_WIDTH = 22

    /**
     * The highlighter is one translucency and four inks, but its width is the
     * one thing a scan or a zoom level changes: the default 22px is too thin
     * for a dense page and too fat for a small one. One machine-wide value is
     * shared by the reader and the right preview, like the pen ink.
     */
    const HIGHLIGHT_WIDTH_MIN = 12

    const HIGHLIGHT_WIDTH_MAX = 40

    /**
     * Clamp a stored highlighter width to the slider's range.
     * @param {number|string} value - the proposed width.
     * @returns {number} an integer between 12 and 40 (22 when unreadable).
     */
    function clampHighlightWidth(value) {
      const number = Number(value)
      if (!Number.isFinite(number)) return HIGHLIGHT_WIDTH
      return Math.max(HIGHLIGHT_WIDTH_MIN, Math.min(HIGHLIGHT_WIDTH_MAX, Math.round(number)))
    }

    /** How many custom colours the picker keeps. */
    const CUSTOM_COLOR_LIMIT = 10

    /**
     * Read the custom colours the user saved from the picker. One list serves
     * every palette: it is the user's own set, not a per-surface setting.
     * @returns {string[]} valid `#rrggbb` colours, newest first.
     */
    function readCustomColors() {
      if (typeof window === 'undefined' || window.localStorage === undefined) return []
      try {
        const raw = window.localStorage.getItem(CUSTOM_COLORS_KEY)
        if (typeof raw !== 'string' || raw === '') return []
        const parsed = JSON.parse(raw)
        if (!Array.isArray(parsed)) return []
        const seen = new Set()
        const list = []
        for (const item of parsed) {
          const color = normalizeHex(typeof item === 'string' ? item : '')
          if (color === null || seen.has(color)) continue
          seen.add(color)
          list.push(color)
          if (list.length >= CUSTOM_COLOR_LIMIT) break
        }
        return list
      } catch {
        return []
      }
    }

    /**
     * Remember the custom colours. A storage failure is not worth a message:
     * the chips stay for this session and the next save tries again.
     * @param {string[]} list - colours to keep, newest first.
     * @returns {void}
     */
    function writeCustomColors(list) {
      if (typeof window === 'undefined' || window.localStorage === undefined) return
      try {
        window.localStorage.setItem(CUSTOM_COLORS_KEY, JSON.stringify(list))
      } catch {
        // private mode or a full quota: this session keeps them in memory
      }
    }

    /**
     * Whether a colour is already one of the fixed palette chips. Used to tell
     * a custom colour from a preset, so the "+" entry can show the custom one.
     * @param {string} color - the current colour.
     * @returns {boolean} true when a fixed chip already offers it.
     */
    function isFixedColor(color) {
      const normalized = normalizeHex(color)
      if (normalized === null) return true
      return [...PEN_COLORS, ...NOTE_COLORS, ...HIGHLIGHT_COLORS, MONO_DARK, MONO_LIGHT]
        .some(item => normalizeHex(item) === normalized)
    }

    /**
     * The "custom colour" entry every fixed palette ends with. The picker opens
     * in an anchored popover — a portal, so a narrow or transformed rail cannot
     * clip or shift it — instead of expanding the rail in place: the inline
     * field used to push the swatch row and cover the toolbar above it. The
     * footer saves the current colour as a chip; the saved chips are offered
     * right under the wheel and removed with a right-click.
     * @param {{ value?: string, onChange: Function, inline?: boolean }} props - current colour and writer; `inline` is accepted for older callers and no longer changes the layout.
     * @returns {import('react').ReactElement} the button and its popover.
     */
    function ColorFieldButton(props) {
      const [open, setOpen] = useState(false)
      const [pos, setPos] = useState(null)
      const [saved, setSaved] = useState(readCustomColors)
      const anchorRef = useRef(null)
      const popRef = useRef(null)
      const label = format('annotCustomColor')
      const value = normalizeHex(props.value)
      const current = value === null ? '' : value
      const custom = current !== '' && !isFixedColor(current)
      const already = current !== '' && saved.includes(current)
      const close = () => {
        setOpen(false)
        setPos(null)
      }
      useEffect(() => {
        if (!open) return undefined
        const onPointer = event => {
          const pop = popRef.current
          const anchor = anchorRef.current
          if (pop !== null && pop.contains(event.target)) return
          if (anchor !== null && anchor.contains(event.target)) return
          close()
        }
        const onKey = event => {
          if (event.key === 'Escape') close()
        }
        window.addEventListener('pointerdown', onPointer, true)
        window.addEventListener('keydown', onKey)
        return () => {
          window.removeEventListener('pointerdown', onPointer, true)
          window.removeEventListener('keydown', onKey)
        }
      }, [open])
      // The card must exist before it can be measured, so the first pass is
      // hidden: centred under the button, flipped above when the window runs
      // out below, and clamped to the window on both sides.
      useLayoutEffect(() => {
        if (!open) return
        const pop = popRef.current
        const anchor = anchorRef.current
        if (pop === null || anchor === null) return
        const a = anchor.getBoundingClientRect()
        const box = pop.getBoundingClientRect()
        const width = box.width > 0 ? box.width : 300
        const height = box.height > 0 ? box.height : 360
        const maxLeft = Math.max(8, window.innerWidth - width - 8)
        const left = Math.max(8, Math.min(a.left + a.width / 2 - width / 2, maxLeft))
        let top = a.bottom + 6
        if (top + height > window.innerHeight - 8) {
          const above = a.top - 6 - height
          top = above >= 8 ? above : Math.max(8, window.innerHeight - height - 8)
        }
        setPos({ left: Math.round(left), top: Math.round(top) })
      }, [open, saved])
      /** Apply one colour and keep the picker open for the next pick. */
      const pick = color => {
        if (typeof props.onChange === 'function') props.onChange(color)
      }
      /** Save what the wheel currently shows; the list is newest-first. */
      const save = () => {
        if (current === '') return
        const next = [current, ...saved.filter(item => item !== current)].slice(0, CUSTOM_COLOR_LIMIT)
        setSaved(next)
        writeCustomColors(next)
      }
      const forget = color => {
        const next = saved.filter(item => item !== color)
        setSaved(next)
        writeCustomColors(next)
      }
      const chips = saved.length === 0
        ? h('span', { className: 'md-color-pop-empty' }, format('customColorEmpty'))
        : saved.map(color => h('button', {
          key: color,
          type: 'button',
          className: 'md-color-swatch md-color-saved',
          style: { background: color },
          title: `${color} · ${format('customColorRemoveHint')}`,
          'aria-label': `${color} · ${format('customColorRemoveHint')}`,
          onClick: () => pick(color),
          onContextMenu: event => {
            event.preventDefault()
            forget(color)
          },
        }))
      const popover = !open ? null : createPortal(h('div', {
        ref: popRef,
        className: 'md-color-pop',
        role: 'dialog',
        'aria-label': format('colorFieldLabel'),
        style: pos === null
          ? { left: '0px', top: '0px', visibility: 'hidden' }
          : { left: `${pos.left}px`, top: `${pos.top}px` },
      },
        h(ColorField, {
          value: props.value,
          onChange: props.onChange,
          label: format('colorFieldLabel'),
        }),
        h('div', { className: 'md-color-pop-saved', role: 'group', 'aria-label': format('customColorSavedHint') }, chips),
        h('div', { className: 'md-color-pop-foot' },
          h(KitButton, {
            type: 'button',
            className: 'md-btn md-btn-small',
            disabled: current === '',
            title: format('customColorSaveHint'),
            onClick: save,
          }, already ? format('customColorSaved') : format('customColorSave')))
      ), document.body)
      return h(React.Fragment, null,
        h(KitButton, {
          ref: anchorRef,
          type: 'button',
          className: 'md-note-color md-color-custom-add',
          style: custom ? { background: current, color: hexLuminance(current) > 0.6 ? MONO_DARK : MONO_LIGHT } : undefined,
          'data-custom': custom ? 'true' : undefined,
          title: label,
          'aria-label': label,
          'aria-haspopup': 'dialog',
          'aria-expanded': open ? 'true' : 'false',
          onMouseDown: event => event.preventDefault(),
          onClick: () => {
            if (open) close()
            else {
              setPos(null)
              setOpen(true)
            }
          },
        }, '＋'),
        popover)
    }

    /**
     * Apply one saved note to a page's annotation list. Shared by the reader and
     * the side preview so both ends store a note the same way: an empty save on
     * an existing note deletes it, surrounding whitespace is dropped, and inner
     * line breaks stay. The draft's colour/size/family are written only when it
     * names them, so older notes keep their exact stored shape.
     * @param {Array<object>} list - the page's annotations.
     * @param {{ index: number, x: number, y: number, w?: number, h?: number, color?: string, fontSize?: number, fontFamily?: string, textAlign?: string }} draft - the edited note.
     * @param {string} raw - what the editor holds.
     * @returns {Array<object>} the new list (a copy; the input is untouched).
     */
    function applyNote(list, draft, raw) {
      const value = String(raw ?? '').replace(/^\s+|\s+$/g, '')
      const next = Array.isArray(list) ? [...list] : []
      const style = {}
      if (draft.color !== undefined) style.color = draft.color
      if (typeof draft.fontSize === 'number' && Number.isFinite(draft.fontSize)) style.fontSize = draft.fontSize
      if (typeof draft.fontFamily === 'string' && draft.fontFamily !== '') style.fontFamily = draft.fontFamily
      if (typeof draft.textAlign === 'string' && draft.textAlign !== '') style.textAlign = draft.textAlign
      // Bold/italic are just two more style fields; an old note without them
      // keeps whatever it had, because only an explicit choice is copied.
      if (draft.fontWeight === 'bold' || draft.fontWeight === 'normal') style.fontWeight = draft.fontWeight
      if (draft.fontStyle === 'italic' || draft.fontStyle === 'normal') style.fontStyle = draft.fontStyle
      if (Number.isFinite(draft.w) && draft.w > 0) style.w = draft.w
      if (Number.isFinite(draft.h) && draft.h > 0) style.h = draft.h
      if (draft.index >= 0 && draft.index < next.length) {
        if (value === '') next.splice(draft.index, 1)
        else next[draft.index] = { ...next[draft.index], text: value, ...style }
        return next
      }
      if (value !== '') next.push({ kind: 'text', x: draft.x, y: draft.y, text: value, ...style })
      return next
    }

    /**
     * How far the eraser reaches at one box width: the cursor's wiping pad is
     * 10px wide, so a 5px radius, plus half the stroke's own width, in page
     * units. Selection keeps the wider `inkReach`: what the cursor covers is how
     * far it wipes (user decision 2026-11-29).
     * @param {number} widthPx - the stroke's width in pixels.
     * @param {number} boxWidth - the page box's width in pixels.
     * @returns {number} the reach in page units.
     */
    function inkEraseReach(widthPx, boxWidth) {
      return (5 + widthPx / 2) / Math.max(1, boxWidth)
    }

    /**
     * The text style controls (size slider, font family, colour). They live in
     * the top toolbar's nested menu, not in the in-place editor.
     * @param {{ style: object, onChange: (patch: object) => void }} props - current style and the setter.
     * @returns {import('react').ReactElement} the control rows.
     */
    function NoteStyleControls(props) {
      const inverted = usePaperInvert()
      const colors = notePalette(inverted)
      const style = props.style
      const size = Number.isFinite(style.fontSize) ? style.fontSize : NOTE_SIZES[0]
      const family = typeof style.fontFamily === 'string' && NOTE_FONTS[style.fontFamily] !== undefined ? style.fontFamily : 'normal'
      const color = typeof style.color === 'string' && style.color !== '' ? style.color : colors[0]
      const bold = style.fontWeight === 'bold'
      const italic = style.fontStyle === 'italic'
      const align = typeof style.textAlign === 'string' ? style.textAlign : 'left'
      return h(React.Fragment, null,
        h('div', { className: 'md-note-style-row' },
          h('span', { className: 'md-note-style-label' }, format('annotFontSize')),
          h('input', {
            type: 'range',
            className: 'md-note-size-range',
            min: 12, max: 48, step: 1,
            value: size,
            'aria-label': format('annotFontSize'),
            onChange: event => props.onChange({ fontSize: Number(event.target.value) }),
          }),
          h('span', { className: 'md-note-size-value' }, `${size}px`)
        ),
        h('div', { className: 'md-note-style-row' },
          h('span', { className: 'md-note-style-label' }, format('annotFontFamily')),
          Object.keys(NOTE_FONTS).map(key => h(KitButton, {
            key,
            type: 'button',
            className: 'md-note-style-btn',
            'data-on': family === key ? 'true' : undefined,
            onMouseDown: event => event.preventDefault(),
            onClick: () => props.onChange({ fontFamily: key }),
          }, format(`annotFont.${key}`)))
        ),
        h('div', { className: 'md-note-style-row' },
          h('span', { className: 'md-note-style-label' }, format('annotTextStyle')),
          h(KitButton, {
            type: 'button',
            className: 'md-note-style-btn md-note-style-bold',
            'data-on': bold ? 'true' : undefined,
            'aria-pressed': bold ? 'true' : 'false',
            title: format('annotBold'),
            'aria-label': format('annotBold'),
            onMouseDown: event => event.preventDefault(),
            onClick: () => props.onChange({ fontWeight: bold ? 'normal' : 'bold' }),
          }, 'B'),
          h(KitButton, {
            type: 'button',
            className: 'md-note-style-btn md-note-style-italic',
            'data-on': italic ? 'true' : undefined,
            'aria-pressed': italic ? 'true' : 'false',
            title: format('annotItalic'),
            'aria-label': format('annotItalic'),
            onMouseDown: event => event.preventDefault(),
            onClick: () => props.onChange({ fontStyle: italic ? 'normal' : 'italic' }),
          }, 'I')
        ),
        h('div', { className: 'md-note-style-row' },
          h('span', { className: 'md-note-style-label' }, format('alignTitle')),
          [['left', 'alignLeft'], ['center', 'alignCenter'], ['right', 'alignRight']].map(item => h(KitButton, {
            key: item[0],
            type: 'button',
            className: 'md-note-style-btn',
            'data-on': align === item[0] ? 'true' : undefined,
            'aria-pressed': align === item[0] ? 'true' : 'false',
            onMouseDown: event => event.preventDefault(),
            onClick: () => props.onChange({ textAlign: item[0] }),
          }, format(item[1])))
        ),
        h('div', { className: 'md-note-style-row' },
          h('span', { className: 'md-note-style-label' }, format('annotColor')),
          colors.map((value, index) => h(KitButton, {
            key: value,
            type: 'button',
            className: 'md-note-color',
            style: { background: value },
            'data-on': (index === 0 ? isMonoInk(color) : color === value) ? 'true' : undefined,
            'aria-label': format('annotColor'),
            onMouseDown: event => event.preventDefault(),
            onClick: () => props.onChange({ color: value }),
          })),
          h(ColorFieldButton, {
            value: color,
            inline: true,
            onChange: hex => props.onChange({ color: hex }),
          })
        )
      )
    }

    /**
     * The pen's settings rows, shared by the reader and the right preview so
     * both panes always offer the same pen. A highlighter is the same pen with
     * a fixed translucent stroke: the colour row switches to the highlighter
     * inks and its own 12–40px size slider; the regular pen keeps its own width.
     * @param {{ color: string, width: number, highlight: boolean, highlightColor: string,
     *   highlightWidth?: number, onColor: Function, onWidth: Function, onHighlight: Function,
     *   onHighlightColor: Function, onHighlightWidth: Function }} props - the pen state and setters.
     * @returns {import('react').ReactElement} the control rows.
     */
    function PenStyleControls(props) {
      const inverted = usePaperInvert()
      const colors = penPalette(inverted)
      const highlight = props.highlight === true
      const highlightColor = HIGHLIGHT_COLORS.includes(props.highlightColor) ? props.highlightColor : HIGHLIGHT_COLORS[0]
      return h(React.Fragment, null,
        h('div', { className: 'md-note-style-row' },
          h('span', { className: 'md-note-style-label' }, format('annotPenKind')),
          h(KitButton, {
            type: 'button', className: 'md-note-style-btn',
            'data-on': highlight ? undefined : 'true',
            'aria-pressed': highlight ? 'false' : 'true',
            title: format('annotHint'),
            onMouseDown: event => event.preventDefault(),
            onClick: () => props.onHighlight(false),
          }, format('annotPenPlain')),
          h(KitButton, {
            type: 'button', className: 'md-note-style-btn',
            'data-on': highlight ? 'true' : undefined,
            'aria-pressed': highlight ? 'true' : 'false',
            title: format('annotHighlightHint'),
            onMouseDown: event => event.preventDefault(),
            onClick: () => props.onHighlight(true),
          }, format('annotHighlight'))),
        highlight
          ? h(React.Fragment, null,
            h('div', { className: 'md-note-style-row' },
              h('span', { className: 'md-note-style-label' }, format('annotHighlightColor')),
              HIGHLIGHT_COLORS.map(value => h(KitButton, {
                key: value,
                type: 'button',
                className: 'md-note-color',
                style: { background: value },
                'data-on': highlightColor === value ? 'true' : undefined,
                'aria-label': `${format('annotHighlightColor')} ${value}`,
                onMouseDown: event => event.preventDefault(),
                onClick: () => props.onHighlightColor(value),
              })),
              h(ColorFieldButton, {
                value: highlightColor,
                inline: true,
                onChange: props.onHighlightColor,
              })),
            h('div', { className: 'md-note-style-row' },
              h('span', { className: 'md-note-style-label' }, format('annotHighlightSize')),
              h('input', {
                type: 'range', min: HIGHLIGHT_WIDTH_MIN, max: HIGHLIGHT_WIDTH_MAX, step: 1,
                value: props.highlightWidth ?? HIGHLIGHT_WIDTH,
                'aria-label': format('annotHighlightSize'),
                onChange: event => props.onHighlightWidth(Number(event.target.value)),
              }),
              h('span', { className: 'md-note-size-value' }, `${props.highlightWidth ?? HIGHLIGHT_WIDTH}px`)))
          : h(React.Fragment, null,
            h('div', { className: 'md-note-style-row' },
              h('span', { className: 'md-note-style-label' }, format('annotColor')),
              colors.map((value, index) => h(KitButton, {
                key: value,
                type: 'button',
                className: 'md-note-color',
                style: { background: value },
                'data-on': (index === 0 ? isMonoInk(props.color) : props.color === value) ? 'true' : undefined,
                'aria-label': value,
                onMouseDown: event => event.preventDefault(),
                onClick: () => props.onColor(value),
              })),
              h(ColorFieldButton, {
                value: props.color,
                inline: true,
                onChange: props.onColor,
              })),
            h('div', { className: 'md-note-style-row' },
              h('span', { className: 'md-note-style-label' }, format('annotWidthHint')),
              h('input', {
                type: 'range', min: 1, max: 10, step: 1,
                value: props.width,
                'aria-label': format('annotWidthHint'),
                onChange: event => props.onWidth(Number(event.target.value) || 2),
              }),
              h('span', { className: 'md-note-size-value' }, `${props.width}px`)))
      )
    }

    /**
     * The top toolbar's "text parameters" menu: a toolbar button that opens the
     * size/family/colour rows, so the in-place editor stays a bare textarea.
     * @param {{ style: object, onChange: (patch: object) => void }} props - the style to edit.
     * @returns {import('react').ReactElement} the nested menu.
     */
    function NoteStyleMenu(props) {
      const [open, setOpen] = useState(false)
      return h('span', { className: 'md-note-style-wrap' },
        h(KitButton, {
          type: 'button',
          className: 'md-btn md-btn-small md-note-style-trigger',
          'aria-haspopup': 'menu',
          'aria-expanded': open ? 'true' : 'false',
          title: format('annotTextHint'),
          onMouseDown: event => event.preventDefault(),
          onClick: () => setOpen(value => !value),
        }, `${format('annotText')} ▾`),
        open
          ? h('div', { className: 'md-note-style-popover', role: 'menu' },
            h(NoteStyleControls, { style: props.style, onChange: props.onChange }))
          : null
      )
    }

    /**
     * In-place editor for a text note. The note is typed on the page: Enter
     * saves, Shift+Enter breaks the line, Esc throws the draft away, and a blur
     * saves what is there. The style controls live in the toolbar now, so the
     * editor is only the transparent textarea with a dashed position outline.
     * @param {{ draft: { text: string, color?: string, fontSize?: number, fontFamily?: string },
     *   onChange: (text: string) => void,
     *   onSave: () => void, onCancel: () => void }} props - the open draft.
     * @returns {import('react').ReactElement} the editor.
     */
    function NoteEditor(props) {
      const inverted = usePaperInvert()
      const draft = props.draft
      const size = Number.isFinite(draft.fontSize) ? draft.fontSize : NOTE_SIZES[0]
      const family = typeof draft.fontFamily === 'string' && NOTE_FONTS[draft.fontFamily] !== undefined ? draft.fontFamily : 'normal'
      const color = typeof draft.color === 'string' && draft.color !== '' ? draft.color : NOTE_COLORS[0]
      const [value, setValue] = useState(String(draft.text ?? ''))
      const areaRef = useRef(null)
      const editorRef = useRef(null)
      const closed = useRef(false)
      useEffect(() => {
        const node = areaRef.current
        if (node === null) return
        node.focus()
        try {
          node.setSelectionRange(node.value.length, node.value.length)
        } catch {
          // some engines refuse selection on a hidden field: focus is enough
        }
      }, [])
      const finish = save => {
        if (closed.current) return
        closed.current = true
        if (save) props.onSave()
        else props.onCancel()
      }
      // The editor is the note box itself: drag-created boxes open at their
      // exact size, and older point notes fall back to a small default box.
      // The canvas mode passes `unbounded`: the box may sit outside the page.
      const unbounded = props.unbounded === true
      const left = unbounded ? Number(draft.x) || 0 : Math.min(1, Math.max(0, draft.x))
      const top = unbounded ? Number(draft.y) || 0 : Math.min(1, Math.max(0, draft.y))
      const width = Math.max(0.04, Number.isFinite(draft.w) ? draft.w : 0.38)
      const height = Math.max(0.035, Number.isFinite(draft.h) ? draft.h : 0.09)
      const pageWidth = unbounded ? width : Math.min(1 - left, width)
      const pageHeight = unbounded ? height : Math.min(1 - top, height)
      return h('div', {
        className: 'md-note-editor',
        ref: editorRef,
        style: { left: `${left * 100}%`, top: `${top * 100}%`, width: `${pageWidth * 100}%`, height: `${pageHeight * 100}%` },
        onPointerDown: event => event.stopPropagation(),
        onPointerMove: event => event.stopPropagation(),
        onDoubleClick: event => event.stopPropagation(),
        // No native menu: this build's textarea menu is dead, so suppress it
        // rather than leave a menu whose rows cannot be clicked.
        onContextMenu: event => { event.preventDefault(); event.stopPropagation() },
      },
        h('textarea', {
          ref: areaRef,
          className: 'md-note-input',
          value,
          rows: Math.min(8, Math.max(2, value.split('\n').length)),
          spellCheck: false,
          placeholder: format('annotTextPlaceholder'),
          'aria-label': format('annotTextPrompt'),
          style: {
            fontSize: `${size}px`,
            fontFamily: NOTE_FONTS[family],
            color: paperInkColor(color, inverted),
            fontStyle: draft.fontStyle === 'italic' ? 'italic' : 'normal',
            fontWeight: draft.fontWeight === 'bold' ? 'bold' : 'normal',
            textAlign: typeof draft.textAlign === 'string' ? draft.textAlign : 'left',
            background: 'transparent',
            border: 'none',
            boxShadow: 'none',
            outline: 'none',
            resize: 'none',
          },
          onChange: event => {
            setValue(event.target.value)
            props.onChange(event.target.value)
          },
          onKeyDown: event => {
            event.stopPropagation()
            if (event.key === 'Escape') {
              event.preventDefault()
              finish(false)
              return
            }
            // Enter while an IME is composing confirms the candidate, not the note.
            const composing = event.nativeEvent === undefined ? false : event.nativeEvent.isComposing === true
            if (event.key === 'Enter' && !event.shiftKey && !composing) {
              event.preventDefault()
              finish(true)
            }
          },
          onBlur: event => {
            const next = event.relatedTarget
            if (next !== null && next !== undefined
              && (editorRef.current !== null && editorRef.current.contains(next)
                || (typeof next.closest === 'function' && next.closest('.md-note-style-popover, .md-note-style-trigger') !== null))) return
            finish(true)
          },
        })
      )
    }

    /**
     * Same references in the same order: nothing to store, nothing to undo.
     * @param {object[]} first - current list.
     * @param {object[]} second - next list.
     * @returns {boolean} true when the edit changed nothing.
     */
    function sameList(first, second) {
      if (first === second) return true
      if (!Array.isArray(first) || !Array.isArray(second) || first.length !== second.length) return false
      for (let index = 0; index < first.length; index += 1) {
        if (first[index] !== second[index]) return false
      }
      return true
    }

    /**
     * Ink for the translated column of the bilingual view. The two columns are
     * independent (they may sit on different pages), so this column keeps its own
     * strokes under a `:right` storage suffix instead of the page's shared list;
     * the original column and the single view are unaffected. The reader's pen,
     * eraser and text tools drive it, but every edit lands only in this column.
     * @param {{ bookId: string, code: string, page: number, store: string, tool: string,
     *   color: string, width: number, onReady: Function, onHistory: Function, onActivate: Function }} props - the page and the reader's current tool.
     * @returns {import('react').ReactElement} the ink layer.
     */
    function ColumnInk(props) {
      const inverted = usePaperInvert()
      const storageKey = `pdfdesk:annots:${props.bookId}:${props.code}:${props.page}:${props.store}`
      const [strokes, setStrokes] = useState([])
      const [draft, setDraft] = useState(null)
      const [textDraft, setTextDraft] = useState(null)
      const [note, setNote] = useState(null)
      const strokesRef = useRef([])
      const draftRef = useRef(null)
      const noteText = useRef('')
      const noteSeq = useRef(0)
      const undoStack = useRef([])
      const redoStack = useRef([])
      const erasing = useRef(false)
      const api = useRef({})
      const HIT = 0.012

      const pointOf = event => inkPointOf(event, event.currentTarget)
      const within = (entry, point) => {
        if (entry.kind === 'text') {
          const box = noteBox(entry)
          return point[0] >= box.x - HIT && point[0] <= box.x + box.w + HIT
            && point[1] >= box.y - HIT && point[1] <= box.y + box.h + HIT
        }
        // This column keeps its fixed page-unit eraser: the shared segment test
        // only needs the reach this column has always used.
        return inkStrokeHits(entry, point, HIT + (Number(entry.width) || 2) / 1000)
      }
      const persist = () => {
        try {
          window.localStorage.setItem(storageKey, JSON.stringify(strokesRef.current))
        } catch {
          // storage full or private mode: the strokes last this session only
        }
      }
      const report = () => {
        if (typeof props.onHistory === 'function') {
          props.onHistory({ undo: undoStack.current.length, redo: redoStack.current.length, count: strokesRef.current.length })
        }
      }
      const commit = next => {
        const current = strokesRef.current
        if (!Array.isArray(next) || sameList(current, next)) return
        undoStack.current.push(current.map(entry => ({ ...entry })))
        if (undoStack.current.length > 40) undoStack.current.shift()
        redoStack.current = []
        strokesRef.current = next
        setStrokes(next)
        persist()
        report()
      }
      // The eraser covers the wiping pad its cursor draws, like the reader's; the
      // fixed page-unit `HIT` stays only for text notes and stroke selection.
      const eraseAt = (event, point) => {
        const node = event.currentTarget
        const width = node !== null && node !== undefined && typeof node.getBoundingClientRect === 'function'
          ? node.getBoundingClientRect().width
          : 0
        commit(strokesRef.current.filter(entry => (width > 0
          ? !inkHit(entry, point, widthPx => inkEraseReach(widthPx, width))
          : !within(entry, point))))
      }
      const undo = () => {
        const previous = undoStack.current.pop()
        if (previous === undefined) return
        redoStack.current.push(strokesRef.current)
        strokesRef.current = previous
        setStrokes(previous)
        persist()
        report()
      }
      const redo = () => {
        const next = redoStack.current.pop()
        if (next === undefined) return
        undoStack.current.push(strokesRef.current)
        strokesRef.current = next
        setStrokes(next)
        persist()
        report()
      }
      api.current = {
        undo,
        redo,
        clear: () => commit([]),
        canUndo: () => undoStack.current.length > 0,
        canRedo: () => redoStack.current.length > 0,
      }
      useEffect(() => {
        if (typeof props.onReady === 'function') props.onReady(api.current)
      })
      useEffect(() => {
        let list = []
        try {
          const raw = window.localStorage.getItem(storageKey)
          const parsed = raw === null ? [] : JSON.parse(raw)
          list = Array.isArray(parsed) ? parsed : []
        } catch {
          list = []
        }
        strokesRef.current = list
        setStrokes(list)
        draftRef.current = null
        setDraft(null)
        setNote(null)
        setTextDraft(null)
        noteText.current = ''
        undoStack.current = []
        redoStack.current = []
        report()
        // The storage key covers the page: a new page replaces the whole state.
        // eslint-disable-next-line react-hooks/exhaustive-deps
      }, [storageKey])
      const setDraftBoth = value => {
        draftRef.current = value
        setDraft(value)
      }
      const noteRef = useRef(null)
      const setNoteBoth = value => {
        noteRef.current = value
        setNote(value)
      }
      const openNote = (point, box) => {
        const list = strokesRef.current
        const index = box === undefined ? list.findIndex(entry => entry.kind === 'text' && within(entry, point)) : -1
        noteSeq.current += 1
        const entry = index >= 0 ? list[index] : null
        noteText.current = entry === null ? '' : String(entry.text ?? '')
        const bounds = entry === null ? null : noteBox(entry)
        const fallbackWidth = Math.min(0.38, Math.max(0.18, 1 - point[0] - 0.02))
        const x = box === undefined ? Math.min(point[0], Math.max(0, 1 - fallbackWidth - 0.02)) : Math.max(0, Math.min(1 - 0.02, box.x))
        const y = box === undefined ? Math.min(point[1], 0.96) : Math.max(0, Math.min(1 - 0.02, box.y))
        const w = bounds === null ? (box === undefined ? fallbackWidth : Math.max(0.04, Math.min(1 - x, box.w))) : bounds.w
        const h = bounds === null ? (box === undefined ? 0.09 : Math.max(0.035, Math.min(1 - y, box.h))) : bounds.h
        setNoteBoth({
          id: noteSeq.current,
          index,
          x: bounds === null ? x : bounds.x,
          y: bounds === null ? y : bounds.y,
          w,
          h,
          text: noteText.current,
          color: entry === null ? props.color : (entry.color ?? props.color),
          fontSize: entry === null || !Number.isFinite(entry.fontSize) ? NOTE_SIZES[0] : entry.fontSize,
          fontFamily: entry === null || typeof entry.fontFamily !== 'string' ? 'normal' : entry.fontFamily,
        })
      }
      const saveNote = id => {
        const current = noteRef.current
        if (current === null || current.id !== id) return
        noteRef.current = null
        setNote(null)
        const text = noteText.current
        noteText.current = ''
        if (current.index < 0 && text.trim() === '') return
        commit(applyNote(strokesRef.current, { ...current, text }, text))
      }
      const cancelNote = () => {
        noteRef.current = null
        setNote(null)
        noteText.current = ''
      }
      const down = event => {
        if (props.tool === '') return
        const point = pointOf(event)
        if (point === null) return
        event.preventDefault()
        if (typeof props.onActivate === 'function') props.onActivate()
        if (props.tool === 'erase') {
          erasing.current = true
          eraseAt(event, point)
          return
        }
        if (props.tool === 'text') {
          // Drag creates the box; a click alone creates nothing.
          if (noteRef.current !== null) saveNote(noteRef.current.id)
          setTextDraft({ x0: point[0], y0: point[1], x1: point[0], y1: point[1] })
          return
        }
        setDraftBoth({ kind: 'stroke', points: [point], color: props.color, width: props.width })
      }
      const move = event => {
        if (props.tool === 'erase' && erasing.current) {
          const point = pointOf(event)
          if (point === null) return
          event.preventDefault()
          eraseAt(event, point)
          return
        }
        if (textDraft !== null) {
          const point = pointOf(event)
          if (point === null) return
          event.preventDefault()
          setTextDraft(current => (current === null ? null : { ...current, x1: point[0], y1: point[1] }))
          return
        }
        const current = draftRef.current
        if (current === null) return
        const point = pointOf(event)
        if (point === null) return
        event.preventDefault()
        const last = current.points[current.points.length - 1]
        if (last !== undefined && Math.hypot(point[0] - last[0], point[1] - last[1]) < 0.0025) return
        setDraftBoth({ ...current, points: [...current.points, point] })
      }
      const up = () => {
        erasing.current = false
        if (textDraft !== null) {
          const box = textDraft
          setTextDraft(null)
          const x = Math.min(box.x0, box.x1)
          const y = Math.min(box.y0, box.y1)
          const w = Math.abs(box.x1 - box.x0)
          const h = Math.abs(box.y1 - box.y0)
          if (w > 0.012 && h > 0.012) openNote([x, y], { x, y, w, h })
          return
        }
        const current = draftRef.current
        if (current === null) return
        setDraftBoth(null)
        if (current.points.length > 1) commit([...strokesRef.current, current])
      }
      return h('div', {
        className: 'md-annot',
        'data-tool': props.tool,
        onPointerDown: down,
        onPointerMove: move,
        onPointerUp: up,
        onPointerLeave: up,
      },
        h(InkMarks, {
          entries: strokes,
          noteTitle: props.tool === '' ? format('annotTextEditHint') : undefined,
          hiddenNoteIndex: note === null ? -1 : note.index,
          onNotePointerDown: props.tool === ''
            ? (index, event) => event.stopPropagation()
            : undefined,
          onNoteDoubleClick: props.tool === ''
            ? (index, event, entry) => {
              event.preventDefault()
              event.stopPropagation()
              noteSeq.current += 1
              noteText.current = String(entry.text ?? '')
              const bounds = noteBox(entry)
              setNoteBoth({
                id: noteSeq.current,
                index,
                x: entry.x,
                y: entry.y,
                w: bounds.w,
                h: bounds.h,
                text: noteText.current,
                color: entry.color ?? props.color,
                fontSize: Number.isFinite(entry.fontSize) ? entry.fontSize : NOTE_SIZES[0],
                fontFamily: typeof entry.fontFamily === 'string' ? entry.fontFamily : 'normal',
                fontWeight: entry.fontWeight === 'bold' ? 'bold' : 'normal',
                fontStyle: entry.fontStyle === 'italic' ? 'italic' : 'normal',
              })
            }
            : undefined,
          drafts: [
            draft === null
              ? null
              : h('polyline', {
                key: 'draft',
                points: draft.points.map(point => `${point[0]},${point[1]}`).join(' '),
                fill: 'none',
                stroke: paperInkColor(draft.color ?? '#e0554a', inverted),
                strokeWidth: draft.width ?? 2,
                opacity: draft.opacity,
                vectorEffect: 'non-scaling-stroke',
                strokeLinecap: 'round',
                strokeLinejoin: 'round',
              }),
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
          ],
        }),
        note === null ? null : h(NoteEditor, {
          key: `note-${note.id}`,
          draft: note,
          onChange: value => { noteText.current = value },
          onSave: () => saveNote(note.id),
          onCancel: cancelNote,
        })
      )
    }

export {
  NOTE_SIZES,
  HIGHLIGHT_COLORS,
  ColorFieldButton,
  applyNote,
  NoteStyleControls,
  PenStyleControls,
  NoteEditor,
  ColumnInk,
  sameList,
  inkEraseReach,
  isMonoInk,
  penPalette,
  HIGHLIGHT_WIDTH,
  clampHighlightWidth,
}
