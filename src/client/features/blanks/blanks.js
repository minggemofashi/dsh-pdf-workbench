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

import { ColorFieldButton, NOTE_SIZE_MIN, NOTE_SIZE_MAX, NoteEditor, inkEraseReach, isMonoInk, penPalette, sameList } from '../ink/controls.js'
import { InkMarks, ShapeMark, paperInkColor } from '../ink/marks.js'
import { ERASER_ICON, annotIcon } from '../reader/icons.js'
import { useChapterView } from '../reader/state.js'
import { clampNoteSize, readInkStyle, useInkStyle, writeInkStyle } from '../settings/ink-style.js'
import { usePaperMode } from '../settings/prefs.js'
import { errorText, request } from '../../shared/api.js'
import { formatTime } from '../../shared/format.js'
import { inkHit, inkPointOfFree, noteBox, smoothStroke } from '../../shared/geometry.js'
import { KitButton, KitModal, NoticeBar } from '../../shared/kit.js'
import { format } from '../../shared/locale.js'
import { PaperInvertProvider } from '../../shared/paper.js'
import { h, useEffect, useRef, useState } from '../../shared/react.js'
import { blankBounds, exportBlankPng, exportSheetJson } from './export.js'
import { MAX_IMAGE_CHARS, imageBox, sanitizeImported, sheetElementsOf } from './sheet-file.js'
import { getSnipClip } from './snip-clipboard.js'
import { BLANKS_CHANGED_EVENT } from '../../shared/events.js'
import { requestDeskOpen } from '../sessions/host.js'

    /** Steps one blank sheet can undo. */
    const BLANK_HISTORY_LIMIT = 40

    /**
     * The A4 reference of the canvas: ink is stored in fractions of this sheet,
     * so 1 unit is 794x1123 canvas pixels at zoom 1. The sheet itself is only a
     * shadow in the middle of the canvas.
     */
    const BLANK_UNIT = { width: 794, height: 1123 }

    /**
     * The coordinate base `view` is measured from, in sheets. It stays at the
     * origin the sheet always used, so a viewport stored by an earlier build
     * opens on exactly the same part of the canvas. The drawn area is not fixed
     * any more: every frame derives it from `view` (see {@link blankWindow}).
     */
    const BLANK_BASE = { u0: -8, v0: -8 }

    /**
     * Sheets of empty canvas a pan may reach past the content: the "do not
     * drift into the void" limit. {@link centerOnContent} is the way back. It
     * follows the ink, so old marks far outside the A4 stay reachable.
     */
    const BLANK_PAN_LIMIT = 40

    /**
     * The part of the endless canvas one pane shows, derived from the view: the
     * A4 fraction at the window's top-left (`u0`/`v0`) and its size in sheets
     * (`uw`/`vh`). The ink `viewBox` and the text/image offsets all use this
     * window, so a mark anywhere inside it lands exactly where the pointer drew
     * it — and a mark outside it was outside the pane, not clipped by a fixed
     * 17 x 17 world.
     * @param {{ x: number, y: number, zoom: number }} current - the pane's view.
     * @param {{ width: number, height: number }} size - the pane size in CSS pixels.
     * @returns {{ u0: number, v0: number, uw: number, vh: number }} the visible window.
     */
    function blankWindow(current, size) {
      const zoom = current.zoom
      return {
        u0: BLANK_BASE.u0 + current.x / (zoom * BLANK_UNIT.width),
        v0: BLANK_BASE.v0 + current.y / (zoom * BLANK_UNIT.height),
        uw: Math.max(0.001, size.width / (zoom * BLANK_UNIT.width)),
        vh: Math.max(0.001, size.height / (zoom * BLANK_UNIT.height)),
      }
    }

    /** Zoom limits for the blank canvas. */
    const BLANK_ZOOM_MIN = 0.2
    const BLANK_ZOOM_MAX = 4

    /** A zoom ease snaps to its target once the gap is this small, and closes this share of it per frame. */
    const BLANK_ZOOM_EPSILON = 0.0005
    const BLANK_ZOOM_EASE = 0.35

    /**
     * How far one wheel pixel moves the zoom. A 100 px notch lands near the old
     * fixed 12% step (1.0015^100 ≈ 1.16), while a trackpad's small deltas move
     * the zoom a little at a time instead of a whole step per event.
     */
    const BLANK_ZOOM_PER_PIXEL = 1.0015

    /** How much of a released pan's speed is left after each 60 Hz frame. */
    const BLANK_PAN_INERTIA = 0.92
    /** A release slower than this (CSS px per 60 Hz frame) does not start a glide. */
    const BLANK_PAN_MIN_SPEED = 0.6
    /** A glide ends once its speed falls under this (CSS px per 60 Hz frame). */
    const BLANK_PAN_STOP_SPEED = 0.12
    /** How many recent moves the release speed is read from, and over how long. */
    const BLANK_PAN_SAMPLES = 5
    const BLANK_PAN_SAMPLE_MS = 120

    /**
     * Clamp a zoom to the canvas limits.
     * @param {number} zoom - the wanted zoom.
     * @returns {number} the zoom the canvas accepts.
     */
    function clampZoom(zoom) {
      if (!Number.isFinite(zoom)) return 1
      return Math.min(BLANK_ZOOM_MAX, Math.max(BLANK_ZOOM_MIN, zoom))
    }

    /**
     * Resize one text box from a corner, keeping the opposite corner fixed.
     * The PDF page's text notes use the same rule, so a box flipped past the
     * opposite edge keeps its positive size instead of inverting.
     * @param {{ x: number, y: number, w: number, h: number }} box - the box before the drag.
     * @param {'nw'|'ne'|'sw'|'se'} corner - the dragged corner.
     * @param {number} dx - page-fraction delta in x.
     * @param {number} dy - page-fraction delta in y.
     * @returns {{ x: number, y: number, w: number, h: number }} the resized box.
     */
    function resizeNoteBox(box, corner, dx, dy) {
      const x = Number(box.x) || 0
      const y = Number(box.y) || 0
      const w = Number(box.w) || 0
      const h = Number(box.h) || 0
      let left = x
      let top = y
      let right = x + w
      let bottom = y + h
      if (corner.includes('w')) left += dx
      else right += dx
      if (corner.includes('n')) top += dy
      else bottom += dy
      return {
        x: Math.min(left, right),
        y: Math.min(top, bottom),
        w: Math.max(0.01, Math.abs(right - left)),
        h: Math.max(0.01, Math.abs(bottom - top)),
      }
    }

    /**
     * Turn the in-memory snip clipboard into a sheet image element. The reader
     * owns cropping and compression; the blank side places the data URL with
     * the same validation and size cap as an imported image.
     * @param {{ src?: unknown, width?: unknown, height?: unknown } | null} clip - the copied region.
     * @param {{ x: number, y: number } | null} center - canvas fractions of the view center.
     * @returns {{ kind: 'image', x: number, y: number, w: number, h: number, src: string } | null} the image element, or null when unusable.
     */
    function snipImageOf(clip, center) {
      if (clip === null || typeof clip !== 'object') return null
      const cx = center !== null && center !== undefined && Number.isFinite(center.x) ? center.x : 0.5
      const cy = center !== null && center !== undefined && Number.isFinite(center.y) ? center.y : 0.5
      const box = imageBox(Number(clip.width), Number(clip.height), cx, cy)
      if (box === null) return null
      const kept = sanitizeImported([{ kind: 'image', ...box, src: clip.src }])
      return kept.length > 0 ? kept[0] : null
    }

    /**
     * The zoom a wheel event asks for: its delta is an exponent, so the size of
     * the gesture decides how far the zoom moves instead of every event taking
     * the same fixed step. Clamped to the canvas limits.
     * @param {number} zoom - the zoom to start from.
     * @param {number} deltaY - the wheel's vertical delta.
     * @param {number} deltaMode - 0 pixels, 1 lines, 2 pages.
     * @returns {number} the zoom to aim at.
     */
    function zoomFromWheel(zoom, deltaY, deltaMode) {
      const unit = deltaMode === 1 ? 16 : deltaMode === 2 ? 400 : 1
      const delta = (Number.isFinite(deltaY) ? deltaY : 0) * unit
      return clampZoom(zoom * Math.pow(BLANK_ZOOM_PER_PIXEL, -delta))
    }

    /**
     * One frame of a zoom ease: the share of the remaining gap it closes, or
     * the target itself once the gap is small enough to snap. Both ends are
     * clamped by the callers, so an eased zoom never leaves the canvas limits.
     * @param {number} current - the zoom on screen.
     * @param {number} target - the zoom being eased to.
     * @returns {number} the zoom for this frame.
     */
    function zoomEaseStep(current, target) {
      const gap = target - current
      return Math.abs(gap) < BLANK_ZOOM_EPSILON ? target : current + gap * BLANK_ZOOM_EASE
    }

    /**
     * Clamp a view so the canvas centre stays inside `bounds` (sheet fractions
     * grown by {@link BLANK_PAN_LIMIT}). Past the limit the offset is clamped —
     * no rubber band — and a view already inside comes back unchanged, which is
     * how the pan inertia tells that it hit the limit.
     * @param {{ x: number, y: number, zoom: number }} next - the wanted view.
     * @param {{ width: number, height: number }} size - the pane size in CSS pixels.
     * @param {{ x0: number, y0: number, x1: number, y1: number }} bounds - the allowed centre box, in sheets.
     * @returns {{ x: number, y: number, zoom: number }} the view to apply.
     */
    function clampBlankView(next, size, bounds) {
      const centreX = BLANK_BASE.u0 + (size.width / 2 + next.x) / (next.zoom * BLANK_UNIT.width)
      const centreY = BLANK_BASE.v0 + (size.height / 2 + next.y) / (next.zoom * BLANK_UNIT.height)
      const x = Math.min(bounds.x1, Math.max(bounds.x0, centreX))
      const y = Math.min(bounds.y1, Math.max(bounds.y0, centreY))
      if (x === centreX && y === centreY) return next
      return {
        x: (x - BLANK_BASE.u0) * next.zoom * BLANK_UNIT.width - size.width / 2,
        y: (y - BLANK_BASE.v0) * next.zoom * BLANK_UNIT.height - size.height / 2,
        zoom: next.zoom,
      }
    }

    /**
     * A scrollbar thumb never gets shorter than this, so a canvas far larger
     * than the pane still leaves something to grab. CSS pixels.
     */
    const BLANK_SCROLL_MIN_THUMB = 24

    /**
     * Where the two scrollbar lanes sit inside the stage, in CSS pixels: `inset`
     * from the edge they run along, `width` across it, and `end` in from the
     * right for the bottom lane so the two never share a corner. The stylesheet
     * carries the same three numbers (`.md-blank-scroll-x`/`-y`); a lane's track
     * is the pane minus them, so changing one side alone would walk the thumb
     * off its lane.
     */
    const BLANK_SCROLL_LANE = { inset: 4, width: 14, end: 22 }

    /**
     * The box the scrollbars span, in A4 fractions: the marks' box, or the
     * origin A4 when the sheet is empty (the paper an empty sheet centres on).
     * The pan limit is deliberately left out — the lanes are for finding the
     * ink, not for walking into empty canvas.
     * @param {object[]} elements - the sheet's marks.
     * @returns {{ x: number, y: number, w: number, h: number }} the content box.
     */
    function blankScrollBox(elements) {
      const box = blankBounds(elements)
      return box === null ? { x: 0, y: 0, w: 1, h: 1 } : box
    }

    /**
     * Each lane's length on a pane of this size: the stage's box minus the
     * lane's own insets.
     * @param {{ width: number, height: number }} size - the pane, CSS pixels.
     * @returns {{ x: number, y: number }} the two track lengths, CSS pixels.
     */
    function blankScrollTrack(size) {
      const width = Number.isFinite(size.width) ? size.width : 0
      const height = Number.isFinite(size.height) ? size.height : 0
      return {
        x: Math.max(0, width - BLANK_SCROLL_LANE.inset - BLANK_SCROLL_LANE.end),
        y: Math.max(0, height - BLANK_SCROLL_LANE.inset * 2),
      }
    }

    /**
     * One lane's numbers, all in CSS pixels: how long the content is on that
     * axis on screen, how long the pane is, how far the pane has scrolled into
     * the content, and the thumb that maps the second onto the first.
     *
     * `view.x`/`view.y` is the screen offset of the canvas origin — the same
     * quantity {@link blankWindow} divides by the zoom — so the content's own
     * start sits at `(origin - base) * zoom * unit - offset` on screen.
     * @param {{ origin: number, size: number, base: number, unit: number,
     *   viewport: number, offset: number, zoom: number, track: number }} axis - one axis' inputs.
     * @returns {{ content: number, viewport: number, offset: number, track: number,
     *   travel: number, ratio: number, length: number, room: number, at: number,
     *   position: number }} the lane.
     */
    function blankScrollLane(axis) {
      const zoom = Number.isFinite(axis.zoom) && axis.zoom > 0 ? axis.zoom : 1
      const track = Math.max(0, Number.isFinite(axis.track) ? axis.track : 0)
      const viewport = Math.max(0, Number.isFinite(axis.viewport) ? axis.viewport : 0)
      const scale = zoom * axis.unit
      const content = Math.max(0.001, Number.isFinite(axis.size) ? axis.size : 0) * scale
      // 0 puts the content's start on the pane's start, `travel` its end.
      const scrolled = (Number.isFinite(axis.offset) ? axis.offset : 0) - (axis.origin - axis.base) * scale
      const travel = Math.max(0, content - viewport)
      const at = travel > 0 ? Math.min(1, Math.max(0, scrolled / travel)) : 0
      // The thumb is the share of the content the pane shows, with a floor so a
      // huge canvas still leaves something to grab.
      const ratio = Math.min(1, Math.max(0, viewport / content))
      const length = Math.min(track, Math.max(BLANK_SCROLL_MIN_THUMB, ratio * track))
      const room = Math.max(0, track - length)
      return { content, viewport, offset: scrolled, track, travel, ratio, length, room, at, position: at * room }
    }

    /**
     * Both lanes of the sheet's scrollbars for one view.
     * @param {{ x: number, y: number, w: number, h: number }} box - the content box.
     * @param {{ width: number, height: number }} size - the pane, CSS pixels.
     * @param {{ x: number, y: number, zoom: number }} view - the pane's view.
     * @returns {{ x: ReturnType<typeof blankScrollLane>, y: ReturnType<typeof blankScrollLane> }} one lane per axis.
     */
    function blankScrollBars(box, size, view) {
      const track = blankScrollTrack(size)
      return {
        x: blankScrollLane({
          origin: box.x, size: box.w, base: BLANK_BASE.u0, unit: BLANK_UNIT.width,
          viewport: size.width, offset: view.x, zoom: view.zoom, track: track.x,
        }),
        y: blankScrollLane({
          origin: box.y, size: box.h, base: BLANK_BASE.v0, unit: BLANK_UNIT.height,
          viewport: size.height, offset: view.y, zoom: view.zoom, track: track.y,
        }),
      }
    }

    /**
     * How far the pane moves for a thumb dragged `delta` pixels along its lane:
     * the thumb's room stands for the content's travel, so the content moves by
     * the share of itself that the thumb moved of its room. The result is a
     * `view.x`/`view.y` delta — the same screen-pixel pan a hand drag writes.
     * @param {ReturnType<typeof blankScrollLane>} lane - the axis being dragged.
     * @param {number} delta - the pointer's travel along the axis, CSS pixels.
     * @returns {number} the offset to add to `view.x` or `view.y`.
     */
    function blankScrollShift(lane, delta) {
      if (!(lane.room > 0) || !(lane.travel > 0) || !Number.isFinite(delta)) return 0
      return (delta / lane.room) * lane.travel
    }

    /**
     * The speed a released pan keeps, in CSS pixels per 60 Hz frame, read from
     * the gesture's last moves: a careful placement stops dead, a flick glides.
     * Only the moves within {@link BLANK_PAN_SAMPLE_MS} of the release count, so
     * a pointer that came to rest before lifting keeps nothing.
     * @param {Array<{ t: number, x: number, y: number }>} samples - client px and ms, oldest first.
     * @returns {{ x: number, y: number } | null} the speed, or null when the release should not glide.
     */
    function panFlickSpeed(samples) {
      if (!Array.isArray(samples) || samples.length < 2) return null
      const last = samples[samples.length - 1]
      const first = samples.find(sample => last.t - sample.t <= BLANK_PAN_SAMPLE_MS)
      const anchor = first === undefined ? samples[0] : first
      const span = last.t - anchor.t
      if (!(span > 0)) return null
      const speed = {
        x: ((last.x - anchor.x) / span) * (1000 / 60),
        y: ((last.y - anchor.y) / span) * (1000 / 60),
      }
      if (!Number.isFinite(speed.x) || !Number.isFinite(speed.y)) return null
      return Math.hypot(speed.x, speed.y) >= BLANK_PAN_MIN_SPEED ? speed : null
    }

    /**
     * Carry a released pan one animation frame: how far it still travels and
     * the speed left for the next frame. The decay counts 60 Hz frames, so a
     * faster screen glides the same distance, and a long stall (a background
     * tab) is capped instead of flinging the sheet across the canvas.
     * @param {{ x: number, y: number }} speed - CSS px per 60 Hz frame.
     * @param {number} elapsed - milliseconds since the previous frame.
     * @returns {{ dx: number, dy: number, speed: { x: number, y: number } }} the step.
     */
    function glideStep(speed, elapsed) {
      // A missing or zero interval counts as one 60 Hz frame: a glide that
      // never advances would keep its frame loop alive forever.
      const interval = Number.isFinite(elapsed) && elapsed > 0 ? elapsed : 1000 / 60
      const frames = Math.min(2, interval / (1000 / 60))
      const left = Math.pow(BLANK_PAN_INERTIA, frames)
      return {
        dx: speed.x * frames,
        dy: speed.y * frames,
        speed: { x: speed.x * left, y: speed.y * left },
      }
    }

    /** A monotonic millisecond clock for gesture speeds. */
    function gestureClock() {
      return typeof performance === 'object' && performance !== null && typeof performance.now === 'function'
        ? performance.now()
        : Date.now()
    }

    /**
     * The pointer positions one move stands for. A pen or a trackpad reports
     * several samples between two paints, and `getCoalescedEvents` hands them
     * over instead of only the newest position. React's synthetic pointer event
     * does not forward the method, so the native event behind it is asked; an
     * event without it (or an empty list) stands for itself.
     * @param {PointerEvent & { nativeEvent?: any }} event - the move.
     * @returns {Array<{ clientX: number, clientY: number }>} the samples, oldest first.
     */
    function pointerSamples(event) {
      const native = event !== null && event !== undefined && typeof event.nativeEvent === 'object' && event.nativeEvent !== null
        ? event.nativeEvent
        : event
      if (native !== null && native !== undefined && typeof native.getCoalescedEvents === 'function') {
        const list = native.getCoalescedEvents()
        if (list !== null && list !== undefined && typeof list.length === 'number' && list.length > 0) {
          return Array.from(list)
        }
      }
      return [event]
    }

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
        // One sheet per chapter (2026-12-09, boss): the button opens the sheet
        // this chapter already has instead of piling up a second one. Only a
        // chapter with no sheet at all creates one.
        if (items.length > 0) {
          openBlank(items[0])
          return
        }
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
        // Pinning is retired (2026-12-09): a sheet belongs to the chapter, not
        // to one page. The function stays only because the Host still accepts a
        // placement on old data; nothing in this build writes one.
        void item
        void pin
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
                    formatTime(item.updatedAt))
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
     * One A4 blank sheet: a white page with the reader's pen, eraser, text boxes
     * and shapes, and nothing else. It is a leaf surface — no PDF document, no
     * page order, no shared plane — so it keeps one array of marks instead of a
     * page store. Marks are committed to the chapter's blank file on a short
     * debounce; closing the sheet flushes whatever is still pending.
     * @param {{ blank: object, bookId: string, code: string, onClose: Function, onSaved?: Function, inline?: boolean }} props - the sheet, its chapter, the close handler and the save callback.
     * @returns {import('react').ReactElement} the sheet in a modal, or inline in the right column.
     */
    function BlankView(props) {
      const blank = props.blank
      // The sheet is white paper on screen only until the reader's paper mode
      // says otherwise; reading it here keeps the main stage, the split pane
      // and the chapter modal on the same auto/on/off answer.
      const { inverted } = usePaperMode()
      const [elements, setElements] = useState(() => (Array.isArray(blank.elements) ? blank.elements : []))
      const elementsRef = useRef(Array.isArray(blank.elements) ? blank.elements : [])
      const [tool, setTool] = useState('pen')
      // The blank sheet draws with the same remembered style as the reader:
      // changing ink, width or note text size here updates every other surface.
      const [inkStyle, setInkStyle] = useInkStyle()
      const color = inkStyle.penColor
      const width = inkStyle.penWidth
      const noteStyle = inkStyle.noteStyle
      const setColor = value => setInkStyle({ penColor: value })
      const setWidth = value => setInkStyle({ penWidth: value })
      const [draftStroke, setDraftStroke] = useState(null)
      const [shapeDraft, setShapeDraft] = useState(null)
      const [textDraft, setTextDraft] = useState(null)
      const [noteEdit, setNoteEdit] = useState(null)
      const [status, setStatus] = useState('')
      const [saveError, setSaveError] = useState('')
      const [historyTick, setHistoryTick] = useState(0)
      // Pasted images are sheet elements like ink, but they can be moved and
      // resized, so the editor tracks which one is selected (P1.5c).
      const [selectedImage, setSelectedImage] = useState(-1)
      const [imageDrag, setImageDrag] = useState(null)
      const [imageResize, setImageResize] = useState(null)
      // Text boxes get the same selection treatment as page notes: the hand
      // drags one to move it, and the corner handles resize the selected box.
      const [selectedNote, setSelectedNote] = useState(-1)
      const [noteDrag, setNoteDrag] = useState(null)
      const [noteResize, setNoteResize] = useState(null)
      const [importing, setImporting] = useState(false)
      const [exportOpen, setExportOpen] = useState(false)
      // The drawing rail can be folded away for a full sheet; the floating
      // handle is the way back (P1.5c 收尾, boss 23:0x).
      const [railHidden, setRailHidden] = useState(false)
      const [notice, setNotice] = useState('')
      // Which scrollbar lane is being dragged: the thumb stays solid while the
      // pointer is down, even after it leaves the thumb. Not a position.
      const [scrollDragAxis, setScrollDragAxis] = useState('')
      const fileInputRef = useRef(null)
      const imageMoveRef = useRef(null)
      const imageResizeRef = useRef(null)
      const noteMoveRef = useRef(null)
      const noteResizeRef = useRef(null)
      const bodyRef = useRef(null)
      // Which blank pane is under the pointer (or holds focus in one pane). A
      // Ctrl+V is only consumed by the sheet the user is actually working in.
      const bodyActiveRef = useRef(false)
      const pasteRef = useRef(null)
      const pageRef = useRef(null)
      const strokeDraftRef = useRef(null)
      const shapeDraftRef = useRef(null)
      const erasing = useRef(false)
      const noteText = useRef('')
      const noteEditRef = useRef(null)
      noteEditRef.current = noteEdit
      const selectImage = index => {
        setSelectedImage(index)
        setSelectedNote(-1)
      }
      const selectNote = index => {
        setSelectedNote(index)
        setSelectedImage(-1)
      }
      const clearSelection = () => {
        setSelectedImage(-1)
        setSelectedNote(-1)
      }
      const undoRef = useRef([])
      const redoRef = useRef([])
      const saveTimer = useRef(null)
      const dirty = useRef(false)
      const boxWidth = useRef(794)
      // The measured pane: the drawn window is the visible part of the canvas,
      // so its size comes from the viewport, not from `view` (which only says
      // where the canvas is panned). A resize has to re-measure it.
      const [panePx, setPanePx] = useState({ width: 0, height: 0 })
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
      // The scrollbar drag in flight: only the way to detach it on unmount, so a
      // sheet that closes mid-drag leaves no window listener behind.
      const scrollRef = useRef(null)
      const viewTimer = useRef(null)
      const fitted = useRef(false)
      // Pan momentum and the zoom ease keep their speed and target in refs, not
      // in state: `view` stays the only position truth, and these only say
      // where the next animation frame takes it.
      const glideRef = useRef(null)
      const zoomTargetRef = useRef(view === null ? 1 : view.zoom)
      const zoomAnchorRef = useRef(null)
      const zoomFrameRef = useRef(0)
      // One frame of pointer work: a press and the moves after it can arrive
      // several times per paint, so they wait here for the frame that publishes
      // them (a stroke keeps every sample, the last position wins for a shape).
      const pendingOpsRef = useRef(null)
      const sampleFrameRef = useRef(0)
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
        // `view` is measured from BLANK_BASE, so a mark at fraction `x` sits
        // (x - u0) sheets into the canvas; `x` is the offset that centres it.
        return {
          x: (box.x - BLANK_BASE.u0) * BLANK_UNIT.width * zoom - (width - boxW * zoom) / 2,
          y: (box.y - BLANK_BASE.v0) * BLANK_UNIT.height * zoom - (height - boxH * zoom) / 2,
          zoom,
        }
      }
      const fitTo = () => {
        stopGlide()
        stopZoom()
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
      /**
       * Centre the sheet's content in the pane without changing the zoom: the
       * way back after a pan, and the escape hatch when the view was left in
       * empty canvas. An empty sheet centres the origin A4.
       * @returns {void}
       */
      const centerOnContent = () => {
        const current = viewRef.current
        if (current === null) return
        stopGlide()
        stopZoom()
        const size = paneSize()
        const box = blankBounds(elementsRef.current)
        const centreX = box === null ? 0.5 : box.x + box.w / 2
        const centreY = box === null ? 0.5 : box.y + box.h / 2
        applyView({
          x: (centreX - BLANK_BASE.u0) * BLANK_UNIT.width * current.zoom - size.width / 2,
          y: (centreY - BLANK_BASE.v0) * BLANK_UNIT.height * current.zoom - size.height / 2,
          zoom: current.zoom,
        })
        flushView()
      }
      /**
       * The allowed view centre, in sheets: the content box (the origin A4 when
       * the sheet is empty) grown by {@link BLANK_PAN_LIMIT}. Following the ink
       * keeps old marks far outside the A4 reachable by panning.
       * @returns {{ x0: number, y0: number, x1: number, y1: number }} the box.
       */
      const panBounds = () => {
        const box = blankBounds(elementsRef.current)
        if (box === null) {
          return {
            x0: -BLANK_PAN_LIMIT,
            y0: -BLANK_PAN_LIMIT,
            x1: 1 + BLANK_PAN_LIMIT,
            y1: 1 + BLANK_PAN_LIMIT,
          }
        }
        return {
          x0: box.x - BLANK_PAN_LIMIT,
          y0: box.y - BLANK_PAN_LIMIT,
          x1: box.x + box.w + BLANK_PAN_LIMIT,
          y1: box.y + box.h + BLANK_PAN_LIMIT,
        }
      }
      /**
       * Clamp a pan target so the view cannot drift into pure empty canvas.
       * Past the limit the offset is clamped (no rubber band).
       * @param {{ x: number, y: number, zoom: number }} next - the wanted view.
       * @returns {{ x: number, y: number, zoom: number }} the view to apply.
       */
      const clampView = next => clampBlankView(next, paneSize(), panBounds())
      /**
       * Stop a released pan where it is: a press, a wheel or the pan limit ends
       * it. The ref is cleared first, so a frame that is still in flight finds
       * nothing to carry and returns.
       * @returns {void}
       */
      const stopGlide = () => {
        const glide = glideRef.current
        if (glide === null) return
        if (glide.frame !== 0) window.cancelAnimationFrame(glide.frame)
        glideRef.current = null
      }
      /**
       * Let the sheet glide after a flick: the release speed decays one
       * animation frame at a time and every frame passes through `clampView`,
       * so the sheet stops at the pan limit instead of sliding into empty
       * canvas (no rubber band, the same rule the drag itself obeys).
       * @param {{ x: number, y: number }} speed - CSS px per 60 Hz frame.
       * @returns {void}
       */
      const startGlide = speed => {
        if (glideRef.current !== null) return
        const glide = { speed, frame: 0, last: 0 }
        glideRef.current = glide
        const step = stamp => {
          if (glideRef.current !== glide) return
          const current = viewRef.current
          if (current === null) {
            stopGlide()
            return
          }
          // A frame callback always carries a timestamp; if one ever does not,
          // assume 60 Hz instead of standing still (a glide that never decays
          // would keep the frame loop alive forever).
          const elapsed = Number.isFinite(stamp) && glide.last !== 0 ? Math.max(0, stamp - glide.last) : 1000 / 60
          glide.last = Number.isFinite(stamp) ? stamp : 0
          const next = glideStep(glide.speed, elapsed)
          // The speed is measured on the screen; the view is stored in canvas
          // units, so a 2x zoom needs half as much of it for the same glide.
          const wanted = {
            x: current.x + next.dx / current.zoom,
            y: current.y + next.dy / current.zoom,
            zoom: current.zoom,
          }
          const clamped = clampView(wanted)
          glide.speed = next.speed
          applyView(clamped)
          if (clamped !== wanted || Math.hypot(glide.speed.x, glide.speed.y) < BLANK_PAN_STOP_SPEED) {
            stopGlide()
            flushView()
            return
          }
          glide.frame = window.requestAnimationFrame(step)
        }
        glide.frame = window.requestAnimationFrame(step)
      }
      /**
       * The zoom the next wheel or button step grows from: the target while an
       * ease is running (so two notches in one frame add up), else the view's.
       * @returns {number} the zoom to step from.
       */
      const zoomBase = () => {
        if (zoomFrameRef.current !== 0) return zoomTargetRef.current
        const current = viewRef.current
        return current === null ? 1 : current.zoom
      }
      /**
       * Stop an in-flight zoom ease where it is: a press, a fit or a new step
       * takes over from the zoom on screen instead of fighting the old target.
       * @returns {void}
       */
      const stopZoom = () => {
        if (zoomFrameRef.current !== 0) {
          window.cancelAnimationFrame(zoomFrameRef.current)
          zoomFrameRef.current = 0
        }
        const current = viewRef.current
        zoomTargetRef.current = current === null ? 1 : current.zoom
      }
      /**
       * One frame of the zoom ease: close part of the gap and keep the anchor
       * still (screen = world * zoom - offset), so the point under the pointer
       * does not drift while the zoom moves.
       * @returns {void}
       */
      const zoomFrame = () => {
        zoomFrameRef.current = 0
        const anchor = zoomAnchorRef.current
        const current = viewRef.current
        if (anchor === null || current === null) return
        const target = zoomTargetRef.current
        const zoom = zoomEaseStep(current.zoom, target)
        applyView({
          x: anchor.worldX * zoom - anchor.px,
          y: anchor.worldY * zoom - anchor.py,
          zoom,
        })
        if (zoom === target) {
          zoomTargetRef.current = zoom
          flushView()
          return
        }
        zoomFrameRef.current = window.requestAnimationFrame(zoomFrame)
      }
      /**
       * Aim the canvas at a zoom and ease toward it. The anchor — the canvas
       * point under the pointer, or the pane's middle for the buttons — holds
       * still while the zoom moves, so a trackpad's many small deltas read as
       * one continuous motion instead of a stack of jumps.
       * @param {number} target - the zoom to reach, clamped to the canvas limits.
       * @param {{ px: number, py: number, worldX: number, worldY: number } | null} anchor - the point to hold still.
       * @returns {void}
       */
      const zoomTo = (target, anchor) => {
        if (viewRef.current === null) return
        zoomTargetRef.current = clampZoom(target)
        zoomAnchorRef.current = anchor
        if (zoomFrameRef.current !== 0) return
        zoomFrameRef.current = window.requestAnimationFrame(zoomFrame)
      }
      /**
       * The canvas point under a pane pixel, and where that pixel is: the
       * anchor a zoom keeps still.
       * @param {number} px - a pixel from the pane's left edge.
       * @param {number} py - a pixel from the pane's top edge.
       * @returns {{ px: number, py: number, worldX: number, worldY: number } | null} the anchor.
       */
      const anchorAt = (px, py) => {
        const current = viewRef.current
        if (current === null) return null
        return {
          px,
          py,
          worldX: (px + current.x) / current.zoom,
          worldY: (py + current.y) / current.zoom,
        }
      }
      useEffect(() => {
        if (fitted.current) return
        fitted.current = true
        // A view restored from storage may sit past the pan limit (older builds
        // had no limit): pull it back so the first drag does not jump.
        if (view !== null) {
          const clamped = clampView(view)
          if (clamped !== view) applyView(clamped)
          return
        }
        const size = paneSize()
        const box = blankBounds(elementsRef.current)
        applyView(fitView(box === null ? { x: 0, y: 0, w: 1, h: 1 } : box, size.width, size.height))
      }, [view])
      // The drawn window is the pane's visible slice of the canvas: keep the
      // pane measurement current so a resize re-derives it instead of leaving
      // the old window (and its viewBox) stretched.
      useEffect(() => {
        const node = viewportRef.current
        if (node === null) return undefined
        const read = () => setPanePx({ width: node.clientWidth, height: node.clientHeight })
        read()
        if (typeof ResizeObserver !== 'function') {
          window.addEventListener('resize', read)
          return () => window.removeEventListener('resize', read)
        }
        const observer = new ResizeObserver(read)
        observer.observe(node)
        return () => observer.disconnect()
      }, [])
      useEffect(() => () => {
        if (viewTimer.current !== null) {
          window.clearTimeout(viewTimer.current)
          viewTimer.current = null
        }
        // A sheet that closes mid-drag must not keep the drag's window listeners.
        if (scrollRef.current !== null) {
          scrollRef.current.detach()
          scrollRef.current = null
        }
        // A sheet that closes mid-gesture must not leave a frame running: the
        // glide and the zoom ease would keep writing into an unmounted view.
        stopGlide()
        if (zoomFrameRef.current !== 0) window.cancelAnimationFrame(zoomFrameRef.current)
        zoomFrameRef.current = 0
        if (sampleFrameRef.current !== 0) window.cancelAnimationFrame(sampleFrameRef.current)
        sampleFrameRef.current = 0
        pendingOpsRef.current = null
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
        setNotice('')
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
        clearSelection()
        apply(previous)
      }
      const redo = () => {
        const next = redoRef.current.pop()
        if (next === undefined) return
        undoRef.current.push(elementsRef.current)
        clearSelection()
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
        const appended = draft.index < 0
        const nextIndex = appended ? elementsRef.current.length : draft.index
        record()
        commit(appended
          ? [...elementsRef.current, entry]
          : elementsRef.current.map((item, index) => (index === draft.index ? entry : item)))
        // A fresh box was made with the text tool: selecting it there would
        // hide its frame and let Delete remove an invisible target. The next
        // hand click selects it, like the page's text boxes.
        if (appended) clearSelection()
        else selectNote(nextIndex)
      }
      const openNote = (box, index) => {
        const existing = index < 0 ? null : elementsRef.current[index] ?? null
        const style = existing === null ? noteStyle : existing
        noteText.current = existing === null ? '' : String(existing.text ?? '')
        if (index < 0) clearSelection()
        else selectNote(index)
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
      const changeNoteSize = value => {
        const number = Number(value)
        if (!Number.isFinite(number)) return
        const next = clampNoteSize(number)
        setInkStyle({ noteStyle: { fontSize: next } })
        setNoteEdit(current => (current === null ? current : { ...current, fontSize: next }))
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
        clearSelection()
      }
      const close = () => {
        if (noteEditRef.current !== null) setNoteEdit(null)
        if (typeof props.onClose === 'function') props.onClose()
      }
      /** The canvas point at the middle of the visible pane (A4 fractions). */
      const centerOfView = () => {
        const node = viewportRef.current
        const current = viewRef.current
        if (node === null || current === null) return { x: 0.5, y: 0.5 }
        return {
          x: BLANK_BASE.u0 + ((node.clientWidth / 2 + current.x) / current.zoom) / BLANK_UNIT.width,
          y: BLANK_BASE.v0 + ((node.clientHeight / 2 + current.y) / current.zoom) / BLANK_UNIT.height,
        }
      }
      /**
       * Paste the region the reader last copied. The reader owns the crop and
       * its data URL; the sheet only places it as a normal image element, so
       * moving, resizing, deleting, undo and the debounced save are the image
       * gestures the sheet already has. Pasting selects the new picture and
       * arms the hand tool, so it can be dragged without picking a tool first.
       * @returns {boolean} whether an image was added.
       */
      const pasteSnip = () => {
        const entry = snipImageOf(getSnipClip(), centerOfView())
        if (entry === null) {
          setSaveError(format('blankImportFailed'))
          return false
        }
        setSaveError('')
        const index = elementsRef.current.length
        record()
        commit([...elementsRef.current, entry])
        selectImage(index)
        setTool('')
        return true
      }
      pasteRef.current = pasteSnip
      // Ctrl/Cmd+V: one copied region can be pasted more than once. A focused
      // field (or an open note editor) keeps its own paste; a sheet only takes
      // the key while it is the one under the pointer, or the only sheet open.
      useEffect(() => {
        if (typeof window === 'undefined') return undefined
        const onKeyDown = event => {
          if (!(event.ctrlKey === true || event.metaKey === true)
            || event.altKey === true || event.shiftKey === true || event.repeat === true) return
          if (event.key !== 'v' && event.key !== 'V') return
          const target = event.target
          if (target !== null && target !== undefined && typeof target.tagName === 'string'
            && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable === true)) return
          if (noteEditRef.current !== null) return
          if (getSnipClip() === null) return
          const body = bodyRef.current
          const onlyBody = typeof document !== 'undefined'
            && document.querySelectorAll('.md-blank-body').length === 1
          const owns = onlyBody || bodyActiveRef.current
            || (body !== null && typeof body.contains === 'function'
              && document.activeElement !== null && document.activeElement !== undefined
              && body.contains(document.activeElement))
          if (!owns) return
          event.preventDefault()
          event.stopPropagation()
          if (pasteRef.current !== null) pasteRef.current()
        }
        window.addEventListener('keydown', onKeyDown)
        return () => window.removeEventListener('keydown', onKeyDown)
      }, [])
      /**
       * Read one image file into a data URL, shrinking it first: a sheet is
       * stored inside the chapter's JSON, and the route caps one write at 8 MiB.
       * @param {File} file - the picked image.
       * @returns {Promise<{ src: string, width: number, height: number }>} the encoded image.
       */
      const readImage = file => new Promise((resolve, reject) => {
        const url = URL.createObjectURL(file)
        const image = new Image()
        image.onload = () => {
          try {
            const scale = Math.min(1, 1400 / Math.max(image.naturalWidth, image.naturalHeight))
            const width = Math.max(1, Math.round(image.naturalWidth * scale))
            const height = Math.max(1, Math.round(image.naturalHeight * scale))
            const canvas = document.createElement('canvas')
            canvas.width = width
            canvas.height = height
            const context = canvas.getContext('2d')
            if (context === null) throw new Error(format('blankImportFailed'))
            context.drawImage(image, 0, 0, width, height)
            // A PNG keeps transparency; photos become JPEG. If even that is too
            // big for one sheet, fall back to a smaller JPEG rather than failing.
            const type = file.type === 'image/png' ? 'image/png' : 'image/jpeg'
            let src = canvas.toDataURL(type, type === 'image/jpeg' ? 0.82 : undefined)
            if (src.length > MAX_IMAGE_CHARS) src = canvas.toDataURL('image/jpeg', 0.72)
            if (src.length > MAX_IMAGE_CHARS) throw new Error(format('blankImportFailed'))
            resolve({ src, width, height })
          } catch (reason) {
            reject(reason)
          } finally {
            URL.revokeObjectURL(url)
          }
        }
        image.onerror = () => {
          URL.revokeObjectURL(url)
          reject(new Error(format('blankImportFailed')))
        }
        image.src = url
      })
      /**
       * Import picked files into the current sheet: images are pasted in the
       * middle of the view, a sheet file's marks are appended where they were
       * saved. One undo step for the whole batch.
       * @param {FileList | File[]} files - the picked files.
       * @returns {Promise<void>} completion after the marks are committed.
       */
      const importFiles = async files => {
        if (importing) return
        setImporting(true)
        setNotice('')
        setSaveError('')
        const additions = []
        let rejected = 0
        for (const file of Array.from(files)) {
          try {
            if (file.type === 'application/json' || /\.json$/iu.test(file.name)) {
              const kept = sanitizeImported(sheetElementsOf(JSON.parse(await file.text())))
              if (kept.length === 0) rejected += 1
              else additions.push(...kept)
              continue
            }
            if (file.type === 'image/png' || file.type === 'image/jpeg' || file.type === 'image/webp') {
              const shot = await readImage(file)
              const center = centerOfView()
              const box = imageBox(shot.width, shot.height, center.x, center.y)
              if (box === null) {
                rejected += 1
                continue
              }
              additions.push({ kind: 'image', ...box, src: shot.src })
              continue
            }
            rejected += 1
          } catch (reason) {
            rejected += 1
            setSaveError(format('blankImportFailed'))
          }
        }
        if (additions.length > 0) {
          const base = elementsRef.current.length
          const firstImage = additions.findIndex(entry => entry.kind === 'image')
          record()
          commit([...elementsRef.current, ...additions])
          if (firstImage >= 0) selectImage(base + firstImage)
          setNotice(format('blankImportDone', { count: additions.length }))
        }
        if (rejected > 0 && additions.length === 0) setSaveError(format('blankImportEmpty'))
        setImporting(false)
      }
      /** Remove one pasted image; its own undo step. */
      const removeImage = index => {
        const entry = elementsRef.current[index]
        if (entry === undefined || entry.kind !== 'image') return
        record()
        commit(elementsRef.current.filter((item, at) => at !== index))
        setSelectedImage(-1)
      }
      /** The image's box, including the position a live drag shows. */
      const imageBoxOf = (entry, index) => {
        if (imageDrag !== null && imageDrag.index === index) return { ...entry, x: imageDrag.x, y: imageDrag.y }
        if (imageResize !== null && imageResize.index === index) return { ...entry, w: imageResize.w, h: imageResize.h }
        return entry
      }
      /**
       * Drag one pasted image. The moved box lives in state while the pointer is
       * down; the sheet is written once on release, as one undo step.
       * @param {number} index - the image's element index.
       * @param {PointerEvent} event - the press.
       * @returns {void}
       */
      const beginImageMove = (index, event) => {
        if (tool !== '' || event.button !== 0) return
        const entry = elementsRef.current[index]
        const current = viewRef.current
        if (entry === undefined || current === null) return
        event.preventDefault()
        event.stopPropagation()
        selectImage(index)
        const state = {
          index,
          startClientX: event.clientX,
          startClientY: event.clientY,
          x: Number(entry.x) || 0,
          y: Number(entry.y) || 0,
          zoom: current.zoom,
          nextX: Number(entry.x) || 0,
          nextY: Number(entry.y) || 0,
          moved: false,
        }
        imageMoveRef.current = state
        const onMove = moveEvent => {
          const live = imageMoveRef.current
          if (live === null) return
          live.nextX = live.x + (moveEvent.clientX - live.startClientX) / live.zoom / BLANK_UNIT.width
          live.nextY = live.y + (moveEvent.clientY - live.startClientY) / live.zoom / BLANK_UNIT.height
          if (Math.abs(moveEvent.clientX - live.startClientX) + Math.abs(moveEvent.clientY - live.startClientY) > 2) live.moved = true
          setImageDrag({ index: live.index, x: live.nextX, y: live.nextY })
        }
        const onUp = () => {
          window.removeEventListener('pointermove', onMove)
          window.removeEventListener('pointerup', onUp)
          const live = imageMoveRef.current
          imageMoveRef.current = null
          setImageDrag(null)
          if (live === null || !live.moved) return
          record()
          commit(elementsRef.current.map((item, at) => (at === live.index
            ? { ...item, x: live.nextX, y: live.nextY }
            : item)))
        }
        window.addEventListener('pointermove', onMove)
        window.addEventListener('pointerup', onUp)
      }
      /**
       * Resize one pasted image from its corner: the two fractions scale by the
       * same factor, so the picture keeps its aspect ratio.
       * @param {number} index - the image's element index.
       * @param {PointerEvent} event - the press on the corner handle.
       * @returns {void}
       */
      const beginImageResize = (index, event) => {
        if (tool !== '' || event.button !== 0) return
        const entry = elementsRef.current[index]
        const current = viewRef.current
        if (entry === undefined || current === null) return
        event.preventDefault()
        event.stopPropagation()
        selectImage(index)
        const state = {
          index,
          startClientX: event.clientX,
          startW: Math.max(0.0001, Number(entry.w) || 0.1),
          startH: Math.max(0.0001, Number(entry.h) || 0.1),
          zoom: current.zoom,
          nextW: Math.max(0.0001, Number(entry.w) || 0.1),
          nextH: Math.max(0.0001, Number(entry.h) || 0.1),
        }
        imageResizeRef.current = state
        const onMove = moveEvent => {
          const live = imageResizeRef.current
          if (live === null) return
          const dw = (moveEvent.clientX - live.startClientX) / live.zoom / BLANK_UNIT.width
          const w = Math.min(8, Math.max(0.03, live.startW + dw))
          const factor = w / live.startW
          live.nextW = w
          live.nextH = Math.min(8, Math.max(0.02, live.startH * factor))
          setImageResize({ index: live.index, w: live.nextW, h: live.nextH })
        }
        const onUp = () => {
          window.removeEventListener('pointermove', onMove)
          window.removeEventListener('pointerup', onUp)
          const live = imageResizeRef.current
          imageResizeRef.current = null
          setImageResize(null)
          if (live === null) return
          if (live.nextW === live.startW && live.nextH === live.startH) return
          record()
          commit(elementsRef.current.map((item, at) => (at === live.index
            ? { ...item, w: live.nextW, h: live.nextH }
            : item)))
        }
        window.addEventListener('pointermove', onMove)
        window.addEventListener('pointerup', onUp)
      }
      /** The text box's current box, including a live move or corner resize. */
      const noteBoxOf = (entry, index) => {
        const base = noteBox(entry)
        if (noteResize !== null && noteResize.index === index) {
          return { x: noteResize.x, y: noteResize.y, w: noteResize.w, h: noteResize.h }
        }
        if (noteDrag !== null && noteDrag.index === index) {
          return { ...base, x: (Number(base.x) || 0) + noteDrag.dx, y: (Number(base.y) || 0) + noteDrag.dy }
        }
        return base
      }
      /**
       * Start moving one text box from the hand tool. The reader's page notes
       * move the same way: the box follows the pointer in page fractions and
       * one undo step is written on release, so a click that never moves does
       * not spend history (and the double click that follows still edits it).
       * @param {number} index - the text box's element index.
       * @param {PointerEvent} event - the press on the note node.
       * @returns {void}
       */
      const beginNoteMove = (index, event) => {
        if (tool !== '' || event.button !== 0) return
        event.stopPropagation()
        // Moving to another box while one is being edited saves the open draft
        // first, exactly like a press on the bare sheet does with a tool picked.
        if (noteEditRef.current !== null) saveNote()
        const entry = elementsRef.current[index]
        const current = viewRef.current
        if (entry === undefined || entry.kind !== 'text' || current === null) return
        selectNote(index)
        // A double click is an edit: keep the first press's selection, let the
        // second press through to the note's own double-click handler.
        if (Number(event.detail) > 1) return
        const state = {
          index,
          startClientX: event.clientX,
          startClientY: event.clientY,
          x: Number(entry.x) || 0,
          y: Number(entry.y) || 0,
          zoom: current.zoom,
          nextX: Number(entry.x) || 0,
          nextY: Number(entry.y) || 0,
          moved: false,
        }
        noteMoveRef.current = state
        const onMove = moveEvent => {
          const live = noteMoveRef.current
          if (live === null) return
          // A release this gesture never heard (pointer left the window) comes
          // back as a move with no button held.
          if (moveEvent.buttons === 0) {
            onUp()
            return
          }
          live.nextX = live.x + (moveEvent.clientX - live.startClientX) / live.zoom / BLANK_UNIT.width
          live.nextY = live.y + (moveEvent.clientY - live.startClientY) / live.zoom / BLANK_UNIT.height
          if (Math.abs(moveEvent.clientX - live.startClientX) + Math.abs(moveEvent.clientY - live.startClientY) > 2) live.moved = true
          setNoteDrag({ index: live.index, dx: live.nextX - live.x, dy: live.nextY - live.y })
          moveEvent.preventDefault()
        }
        const onUp = () => {
          window.removeEventListener('pointermove', onMove)
          window.removeEventListener('pointerup', onUp)
          window.removeEventListener('pointercancel', onUp)
          const live = noteMoveRef.current
          noteMoveRef.current = null
          setNoteDrag(null)
          if (live === null || !live.moved) return
          const current = elementsRef.current[live.index]
          if (current === undefined || current.kind !== 'text') return
          record()
          commit(elementsRef.current.map((item, at) => (at === live.index
            ? { ...item, x: live.nextX, y: live.nextY }
            : item)))
        }
        window.addEventListener('pointermove', onMove)
        window.addEventListener('pointerup', onUp)
        window.addEventListener('pointercancel', onUp)
      }
      /**
       * Resize the selected text box from one corner. The opposite corner stays
       * fixed and the result is committed as one undo step when the pointer is
       * released.
       * @param {number} index - the text box's element index.
       * @param {'nw'|'ne'|'sw'|'se'} corner - the dragged corner.
       * @param {PointerEvent} event - the press on the corner handle.
       * @returns {void}
       */
      const beginNoteResize = (index, corner, event) => {
        if (tool !== '' || event.button !== 0) return
        const entry = elementsRef.current[index]
        const current = viewRef.current
        if (entry === undefined || entry.kind !== 'text' || current === null) return
        event.preventDefault()
        event.stopPropagation()
        selectNote(index)
        const original = noteBox(entry)
        const state = {
          index,
          corner,
          startClientX: event.clientX,
          startClientY: event.clientY,
          zoom: current.zoom,
          original,
          next: original,
        }
        noteResizeRef.current = state
        const onMove = moveEvent => {
          const live = noteResizeRef.current
          if (live === null) return
          if (moveEvent.buttons === 0) {
            onUp()
            return
          }
          const dx = (moveEvent.clientX - live.startClientX) / live.zoom / BLANK_UNIT.width
          const dy = (moveEvent.clientY - live.startClientY) / live.zoom / BLANK_UNIT.height
          live.next = resizeNoteBox(live.original, live.corner, dx, dy)
          setNoteResize({ index: live.index, ...live.next })
          moveEvent.preventDefault()
        }
        const onUp = () => {
          window.removeEventListener('pointermove', onMove)
          window.removeEventListener('pointerup', onUp)
          window.removeEventListener('pointercancel', onUp)
          const live = noteResizeRef.current
          noteResizeRef.current = null
          setNoteResize(null)
          if (live === null) return
          const next = live.next
          const current = elementsRef.current[live.index]
          if (current === undefined || current.kind !== 'text') return
          if (next.x === live.original.x && next.y === live.original.y
            && next.w === live.original.w && next.h === live.original.h) return
          record()
          commit(elementsRef.current.map((item, at) => (at === live.index
            ? { ...item, x: next.x, y: next.y, w: next.w, h: next.h }
            : item)))
        }
        window.addEventListener('pointermove', onMove)
        window.addEventListener('pointerup', onUp)
        window.addEventListener('pointercancel', onUp)
      }
      /** Remove one selected text box; its own undo step. */
      const removeNote = index => {
        const entry = elementsRef.current[index]
        if (entry === undefined || entry.kind !== 'text') return
        record()
        commit(elementsRef.current.filter((item, at) => at !== index))
        setSelectedNote(-1)
        if (noteEditRef.current !== null && noteEditRef.current.index === index) setNoteEdit(null)
      }
      // A drawing tool never keeps a selection from the hand tool: its handles
      // would be hidden and Delete would remove a mark the user cannot see.
      useEffect(() => {
        if (tool === '') return
        setSelectedImage(-1)
        setSelectedNote(-1)
      }, [tool])
      // Delete (or Escape) acts on the selected image or text box only, and
      // never while the user is typing in the text editor.
      useEffect(() => {
        if (selectedImage < 0 && selectedNote < 0) return undefined
        const onKey = event => {
          if (event.key === 'Escape') {
            clearSelection()
            return
          }
          if (event.key !== 'Delete' && event.key !== 'Backspace') return
          const node = event.target
          if (node !== null && node !== undefined
            && (node.tagName === 'INPUT' || node.tagName === 'TEXTAREA' || node.isContentEditable === true)) return
          event.preventDefault()
          if (selectedNote >= 0) removeNote(selectedNote)
          else if (selectedImage >= 0) removeImage(selectedImage)
        }
        window.addEventListener('keydown', onKey)
        return () => window.removeEventListener('keydown', onKey)
      }, [selectedImage, selectedNote])
      // The export menu closes on a press elsewhere or Escape, like the pane's
      // add menu.
      useEffect(() => {
        if (!exportOpen || typeof document === 'undefined') return undefined
        const onPointerDown = event => {
          const target = event.target
          if (target !== null && target !== undefined && typeof target.closest === 'function'
            && target.closest('.md-blank-export-wrap') !== null) return
          setExportOpen(false)
        }
        const onKeyDown = event => {
          if (event.key !== 'Escape') return
          setExportOpen(false)
        }
        document.addEventListener('pointerdown', onPointerDown, true)
        document.addEventListener('keydown', onKeyDown, true)
        return () => {
          document.removeEventListener('pointerdown', onPointerDown, true)
          document.removeEventListener('keydown', onKeyDown, true)
        }
      }, [exportOpen])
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
        // The draft shows the same average the release will store, so the
        // stroke does not twitch when the pen lifts (the reader keeps its raw
        // draft; only this sheet opts in).
        smoothLive: true,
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
          BLANK_BASE.u0 + ((event.clientX - rect.left + current.x) / current.zoom) / BLANK_UNIT.width,
          BLANK_BASE.v0 + ((event.clientY - rect.top + current.y) / current.zoom) / BLANK_UNIT.height,
        ]
      }
      /**
       * Start a pan. The moves are sampled here so the release can tell a flick
       * from a careful placement; `down` has already stopped any glide or zoom
       * ease that was still running.
       * @param {PointerEvent} event - the press.
       * @returns {void}
       */
      const beginPan = event => {
        const current = viewRef.current
        if (current === null) return
        panRef.current = {
          x0: event.clientX,
          y0: event.clientY,
          view: current,
          pointerId: event.pointerId,
          samples: [{ t: gestureClock(), x: event.clientX, y: event.clientY }],
        }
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
        pan.samples.push({ t: gestureClock(), x: event.clientX, y: event.clientY })
        if (pan.samples.length > BLANK_PAN_SAMPLES) pan.samples.shift()
        applyView(clampView({
          x: pan.view.x - (event.clientX - pan.x0) / pan.view.zoom,
          y: pan.view.y - (event.clientY - pan.y0) / pan.view.zoom,
          zoom: pan.view.zoom,
        }))
      }
      /**
       * End the drag. The moves just before the release decide whether the
       * sheet keeps gliding (a flick) or stops where it is (a careful
       * placement); a cancelled pointer or a lost capture never glides.
       * @param {PointerEvent} [event] - the release.
       * @returns {void}
       */
      const endPan = event => {
        const pan = panRef.current
        if (pan === null) return
        panRef.current = null
        // A capture that is never released keeps `panRef` armed when the
        // matching pointerup is lost (a modal opening, an alt-tab), and the
        // sheet then pans on a plain hover. Release here, and let the
        // `lostpointercapture` handler below end the same gesture when the
        // browser drops the capture on its own.
        const node = viewportRef.current
        if (node !== null && typeof node.releasePointerCapture === 'function') {
          try { node.releasePointerCapture(pan.pointerId) } catch { /* already released */ }
        }
        // The release point counts too: a pointer that came to rest before
        // lifting must not glide on the speed it had a moment earlier.
        const released = event !== null && event !== undefined && Number.isFinite(event.clientX)
        if (released) pan.samples.push({ t: gestureClock(), x: event.clientX, y: event.clientY })
        const speed = released && event.type === 'pointerup' ? panFlickSpeed(pan.samples) : null
        if (speed === null) flushView()
        else startGlide(speed)
      }
      /**
       * Start a thumb drag. The pointer's travel along the lane maps onto the
       * canvas through {@link blankScrollShift}, and every frame passes through
       * `clampView`, so the lane cannot walk the sheet past the pan limit. Only
       * `view` is written — the lane is a second way to pan, not a second
       * position — and the save keeps its debounce: one flush on release.
       * @param {'x' | 'y'} axis - which lane.
       * @param {ReturnType<typeof blankScrollLane>} lane - that lane's numbers for this render.
       * @param {PointerEvent} event - the press on the thumb.
       * @returns {void}
       */
      const beginScrollDrag = (axis, lane, event) => {
        const start = viewRef.current
        if (start === null || event.button !== 0 || !(lane.room > 0)) return
        event.preventDefault()
        // The press belongs to the thumb, not to the canvas: no pan, no mark.
        event.stopPropagation()
        stopGlide()
        stopZoom()
        setScrollDragAxis(axis)
        const startClient = axis === 'y' ? event.clientY : event.clientX
        const onMove = moveEvent => {
          // A release this gesture never heard (the pointer left the window, a
          // window switch) comes back as a move with no button held: end the
          // drag there instead of letting the sheet follow a bare hover.
          if (moveEvent.buttons === 0) {
            onUp()
            return
          }
          const now = axis === 'y' ? moveEvent.clientY : moveEvent.clientX
          const shift = blankScrollShift(lane, now - startClient)
          moveEvent.preventDefault()
          applyView(clampView(axis === 'y'
            ? { x: start.x, y: start.y + shift, zoom: start.zoom }
            : { x: start.x + shift, y: start.y, zoom: start.zoom }))
        }
        const detach = () => {
          window.removeEventListener('pointermove', onMove)
          window.removeEventListener('pointerup', onUp)
          window.removeEventListener('pointercancel', onUp)
        }
        const onUp = () => {
          detach()
          scrollRef.current = null
          setScrollDragAxis('')
          flushView()
        }
        // `detach` unhooks the listeners without saving; `stop` is the release,
        // which the wheel also takes over with so a zoom never lands on a lane
        // measured for the old zoom.
        scrollRef.current = { detach, stop: onUp }
        window.addEventListener('pointermove', onMove)
        window.addEventListener('pointerup', onUp)
        window.addEventListener('pointercancel', onUp)
      }
      const wheel = event => {
        const node = viewportRef.current
        const current = viewRef.current
        if (node === null || current === null) return
        event.preventDefault()
        // The wheel takes over from a glide or a thumb drag; it never adds to one.
        stopGlide()
        if (scrollRef.current !== null) scrollRef.current.stop()
        if (event.ctrlKey || event.metaKey) {
          const rect = node.getBoundingClientRect()
          // The delta decides how far the zoom goes (a trackpad nudge a little,
          // a full notch ~16%) and the pointer stays the anchor; the ease runs
          // on the animation frame, so a burst of notches is one motion.
          zoomTo(
            zoomFromWheel(zoomBase(), event.deltaY, event.deltaMode),
            anchorAt(event.clientX - rect.left, event.clientY - rect.top))
          return
        }
        const dx = event.shiftKey ? (event.deltaY !== 0 ? event.deltaY : event.deltaX) : event.deltaX
        const dy = event.shiftKey ? 0 : event.deltaY
        applyView(clampView({ x: current.x + dx / current.zoom, y: current.y + dy / current.zoom, zoom: current.zoom }))
        scheduleView()
      }
      /**
       * The −/+ buttons keep their discrete 20% step, but the zoom still eases
       * into place (anchored at the pane's middle) instead of jumping.
       * @param {number} factor - the step.
       * @returns {void}
       */
      const zoomBy = factor => {
        const current = viewRef.current
        if (current === null) return
        stopGlide()
        const size = paneSize()
        zoomTo(zoomBase() * factor, anchorAt(size.width / 2, size.height / 2))
      }
      // React attaches wheel listeners as passive, and Ctrl+wheel is the
      // browser's own zoom gesture: the canvas needs a non-passive listener of
      // its own or zooming the sheet would zoom the whole app instead.
      const wheelRef = useRef(null)
      wheelRef.current = wheel
      useEffect(() => {
        // The scrollbar lanes are the viewport's siblings, so the wheel is heard
        // on the stage — the same box — or two fingers over a thumb would do
        // nothing.
        const node = viewportRef.current === null ? null : viewportRef.current.parentElement
        if (node === null) return undefined
        const handler = event => {
          if (wheelRef.current !== null) wheelRef.current(event)
        }
        node.addEventListener('wheel', handler, { passive: false })
        return () => node.removeEventListener('wheel', handler)
      }, [])
      /**
       * Publish the frame's ink work: one draft update for the whole batch, so
       * the sheet renders once per paint instead of once per pointer event.
       * @returns {void}
       */
      const flushInk = () => {
        if (sampleFrameRef.current !== 0) {
          window.cancelAnimationFrame(sampleFrameRef.current)
          sampleFrameRef.current = 0
        }
        const ops = pendingOpsRef.current
        pendingOpsRef.current = null
        if (ops === null) return
        for (const op of ops) {
          if (op.kind === 'down') inkGestures.down(op.event, op.point)
          else inkGestures.moveMany(op.items)
        }
      }
      /**
       * Queue one piece of ink work for the next frame. A press and the moves
       * after it can arrive several times per paint, and the sheet only needs
       * to show the newest state once.
       * @param {{ kind: 'down', event: PointerEvent, point: number[] }
       *   | { kind: 'samples', items: Array<{ event: { clientX: number, clientY: number }, point: number[] }> }} op - the work.
       * @returns {void}
       */
      const queueInk = op => {
        if (pendingOpsRef.current === null) pendingOpsRef.current = []
        pendingOpsRef.current.push(op)
        if (sampleFrameRef.current === 0) sampleFrameRef.current = window.requestAnimationFrame(flushInk)
      }
      const down = event => {
        if (event.button !== 0) return
        // A press takes the canvas back: a glide or a zoom ease still running
        // stops here, so the pen writes where the paper is now.
        stopGlide()
        stopZoom()
        if (tool === '') {
          // A press on the bare canvas clears the selection; an image or a
          // text box stops its own press before it reaches here.
          clearSelection()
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
        // The press rides the frame with the moves after it: one draft covers
        // the first point and every coalesced sample, instead of one render
        // for the press and one per move.
        queueInk({ kind: 'down', event, point })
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
        // A press may still be waiting for its frame: the gesture is armed by
        // the queue too, not only by the draft that has not been built yet.
        if (strokeDraftRef.current === null && shapeDraftRef.current === null
          && !erasing.current && pendingOpsRef.current === null) return
        const items = []
        for (const sample of pointerSamples(event)) {
          const point = pointOf(sample)
          if (point !== null) items.push({ event: sample, point })
        }
        if (items.length === 0) return
        event.preventDefault()
        queueInk({ kind: 'samples', items })
      }
      const up = event => {
        if (panRef.current !== null) {
          endPan(event)
          return
        }
        // The release cannot wait for a frame: the last samples must land
        // before the stroke is committed, or it ends short of where the pen
        // lifted.
        flushInk()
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
      // The slice of the endless canvas this pane shows. `view` is the only
      // position truth; the window is its inverse, so ink drawn anywhere the
      // user can reach is on screen instead of being clipped to a fixed world.
      const pane = panePx.width > 0 && panePx.height > 0 ? panePx : paneSize()
      const frame = blankWindow(view === null ? { x: 0, y: 0, zoom: 1 } : view, pane)
      // The scrollbars' numbers: the lane spans the ink's box (the origin A4 when
      // the sheet is empty), so the track is fixed to the marks and only the
      // thumb's length and place follow the view. A zoom moves them through this
      // same expression — the thumb is the pane's share of the content — with no
      // state of its own.
      const scrollBars = view === null ? null : blankScrollBars(blankScrollBox(elements), pane, view)
      /**
       * One scrollbar lane, or null when that axis has nothing to scroll: a
       * full-length thumb would read as a frame around the paper.
       * @param {'x' | 'y'} axis - which lane.
       * @returns {import('react').ReactElement | null} the lane.
       */
      const scrollLaneOf = axis => {
        const lane = scrollBars === null ? null : scrollBars[axis]
        if (lane === null || !(lane.travel > 0)) return null
        return h('div', {
          key: `blank-scroll-${axis}`,
          className: `md-blank-scroll md-blank-scroll-${axis}`,
          // The lane is a pointer affordance for a canvas that pans with the
          // hand or the wheel; it carries no reading for a screen reader.
          'aria-hidden': 'true',
        }, h('span', {
          key: 'thumb',
          className: 'md-blank-scroll-thumb',
          'data-on': scrollDragAxis === axis ? 'true' : undefined,
          style: axis === 'y'
            ? { top: `${lane.position}px`, height: `${lane.length}px` }
            : { left: `${lane.position}px`, width: `${lane.length}px` },
          onPointerDown: event => beginScrollDrag(axis, lane, event),
        }))
      }
      const noteResizeEntry = noteResize === null
        ? null
        : (() => {
          const entry = elements[noteResize.index]
          return entry === undefined || entry.kind !== 'text'
            ? null
            : { ...entry, x: noteResize.x, y: noteResize.y, w: noteResize.w, h: noteResize.h }
        })()
      const selectedNoteEntry = selectedNote >= 0 ? elements[selectedNote] : undefined
      const selectedBox = selectedNoteEntry !== undefined && selectedNoteEntry.kind === 'text'
        ? noteBoxOf(selectedNoteEntry, selectedNote)
        : null
      // The selection frame sits in pane pixels rather than the scaled world,
      // so its border and handles keep one size at every zoom, like the image
      // tools. Pointer events stay off the frame itself; only its handles and
      // delete button listen, so the note under it still starts the drag.
      const noteSelection = view === null || tool !== '' || noteEdit !== null || selectedBox === null
        ? null
        : h('div', { className: 'md-blank-select' },
          h('div', {
            className: 'md-blank-text-box',
            style: {
              left: `${(selectedBox.x - frame.u0) * BLANK_UNIT.width * view.zoom}px`,
              top: `${(selectedBox.y - frame.v0) * BLANK_UNIT.height * view.zoom}px`,
              width: `${selectedBox.w * BLANK_UNIT.width * view.zoom}px`,
              height: `${selectedBox.h * BLANK_UNIT.height * view.zoom}px`,
            },
          },
            ['nw', 'ne', 'sw', 'se'].map(corner => h('span', {
              key: corner,
              className: 'md-blank-text-handle',
              'data-corner': corner,
              title: format('blankImageResize'),
              'aria-hidden': true,
              style: {
                left: corner === 'nw' || corner === 'sw' ? '0%' : '100%',
                top: corner === 'nw' || corner === 'ne' ? '0%' : '100%',
              },
              onPointerDown: event => beginNoteResize(selectedNote, corner, event),
            })),
            h('button', {
              type: 'button',
              className: 'md-blank-text-delete',
              title: format('trashAction'),
              'aria-label': format('trashAction'),
              onPointerDown: event => event.stopPropagation(),
              onClick: event => {
                event.stopPropagation()
                removeNote(selectedNote)
              },
            }, '×')))
      const content = h('div', {
        className: 'md-blank-body',
        ref: bodyRef,
        'data-paper': inverted ? 'invert' : undefined,
        onPointerEnter: () => { bodyActiveRef.current = true },
        onPointerLeave: () => { bodyActiveRef.current = false },
        onPointerDownCapture: () => { bodyActiveRef.current = true },
      },
          railHidden
            ? h(KitButton, {
              type: 'button',
              className: 'md-btn md-btn-small md-blank-rail-handle',
              title: format('sideShowToolbar'),
              'aria-label': format('sideShowToolbar'),
              onClick: () => setRailHidden(false),
            }, annotIcon('M4 9l8 8 8-8M5 4h14'))
            : h('div', { className: 'md-blank-rail', role: 'toolbar', 'aria-label': format('annotTools') },
            h('div', { className: 'md-blank-group', 'data-label': format('annotTools') },
            tools.map(item => h(KitButton, {
              key: item[0] === '' ? 'hand' : item[0],
              type: 'button',
              className: 'md-rail-btn',
              'data-on': tool === item[0] ? 'true' : undefined,
              'aria-pressed': tool === item[0] ? 'true' : 'false',
              title: format(item[1]),
              'aria-label': format(item[1]),
              onClick: () => setTool(current => (current === item[0] && item[0] !== '' ? '' : item[0])),
            }, annotIcon(item[2])))),
            h('span', { className: 'md-rail-sep', 'aria-hidden': true }),
            h('div', { className: 'md-blank-group', 'data-label': format('annotColorHint') },
            h('div', { className: 'md-blank-colors' },
              penPalette(inverted).map((option, index) => h(KitButton, {
                key: option,
                type: 'button',
                className: 'md-note-color',
                style: { background: option },
                'data-on': (index === 0 ? isMonoInk(color) : color === option) ? 'true' : undefined,
                'aria-label': option,
                onMouseDown: event => event.preventDefault(),
                onClick: () => setColor(option),
              })),
              h(ColorFieldButton, { value: color, onChange: setColor }))),
            h('div', { className: 'md-blank-group', 'data-label': format('annotWidthHint') },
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
            )),
            h('span', { className: 'md-rail-sep', 'aria-hidden': true }),
            tool === 'text'
              ? h('div', { className: 'md-blank-group', 'data-label': format('annotFontSize') },
                h('span', { className: 'md-note-style-row md-blank-width' },
                  h('span', { className: 'md-note-style-label' }, format('annotFontSize')),
                  h('input', {
                    type: 'range',
                    min: NOTE_SIZE_MIN, max: NOTE_SIZE_MAX, step: 1,
                    value: noteStyle.fontSize,
                    'aria-label': format('annotFontSize'),
                    onChange: event => changeNoteSize(event.target.value),
                  }),
                  h('span', { className: 'md-note-size-value' }, `${noteStyle.fontSize}px`)
                ))
              : null,
            h('div', { className: 'md-blank-group' },
            h(KitButton, {
              type: 'button', className: 'md-rail-btn',
              title: format('readerZoomOut'), 'aria-label': format('readerZoomOut'),
              onClick: () => zoomBy(1 / 1.2),
            }, '−'),
            h(KitButton, {
              type: 'button', className: 'md-rail-btn',
              title: format('canvasCenterHint'), 'aria-label': format('canvasCenterHint'),
              onClick: centerOnContent,
            }, annotIcon('M12 4v16M4 12h16M12 8a4 4 0 1 0 0 8a4 4 0 0 0 0-8')),
            h(KitButton, {
              type: 'button', className: 'md-rail-btn md-blank-zoom',
              title: format('readerFitScreen'), 'aria-label': format('readerFitScreen'),
              onClick: fitTo,
            }, `${Math.round((view === null ? 1 : view.zoom) * 100)}%`),
            h(KitButton, {
              type: 'button', className: 'md-rail-btn',
              title: format('readerZoomIn'), 'aria-label': format('readerZoomIn'),
              onClick: () => zoomBy(1.2),
            }, '+')),
            h('span', { className: 'md-rail-sep', 'aria-hidden': true }),
            h('div', { className: 'md-blank-group' },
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
            }, annotIcon('M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14'))),
            h('div', { className: 'md-blank-group' },
            h('span', { className: 'md-blank-export-wrap' },
              h(KitButton, {
                type: 'button', className: 'md-rail-btn',
                title: format('blankExport'), 'aria-label': format('blankExport'),
                'aria-haspopup': 'menu',
                'aria-expanded': exportOpen ? 'true' : 'false',
                onClick: () => setExportOpen(open => !open),
              }, annotIcon('M12 3v12M7 10l5 5 5-5M4 19h16')),
              exportOpen
                ? h('div', { className: 'md-blank-export-menu', role: 'menu', 'aria-label': format('blankExport') },
                  h('button', {
                    type: 'button',
                    className: 'md-view-row',
                    role: 'menuitem',
                    onClick: () => {
                      setExportOpen(false)
                      void exportBlankPng({ ...blank, size: blank.size }, elementsRef.current, blank.title === '' ? format('blankTitle') : blank.title)
                        .catch(reason => setSaveError(`${format('blankExportFailed')}${errorText(reason)}`))
                    },
                  }, format('blankExport')),
                  h('button', {
                    type: 'button',
                    className: 'md-view-row',
                    role: 'menuitem',
                    title: format('blankExportFileHint'),
                    onClick: () => {
                      setExportOpen(false)
                      try {
                        exportSheetJson(blank, elementsRef.current)
                      } catch (reason) {
                        setSaveError(`${format('blankExportFailed')}${errorText(reason)}`)
                      }
                    },
                  }, format('blankExportFile')))
                : null),
            h(KitButton, {
              type: 'button', className: 'md-rail-btn',
              disabled: importing,
              title: format('blankFileImportHint'), 'aria-label': format('blankImport'),
              onClick: () => {
                if (fileInputRef.current !== null) fileInputRef.current.click()
              },
            }, annotIcon('M12 21V9M7 14l5-5 5 5M4 4h16'))),
            h('input', {
              key: 'blank-file',
              ref: fileInputRef,
              type: 'file',
              accept: 'image/png,image/jpeg,image/webp,application/json,.json',
              multiple: true,
              style: { display: 'none' },
              onChange: event => {
                const files = event.target.files === null || event.target.files === undefined
                  ? []
                  : Array.from(event.target.files)
                // Reset first, so picking the same file twice imports twice.
                event.target.value = ''
                if (files.length > 0) void importFiles(files)
              },
            }),
            h('div', { className: 'md-blank-tail' },
            h('span', { className: 'md-blank-status', role: 'status', 'data-state': status === '' ? undefined : status }, statusText),
            h(KitButton, {
              type: 'button', className: 'md-rail-btn',
              title: format('sideHideToolbar'), 'aria-label': format('sideHideToolbar'),
              onClick: () => {
                setExportOpen(false)
                setRailHidden(true)
              },
            }, annotIcon('M4 15l8-8 8 8M5 20h14')),
            // Inline (right column) has no modal chrome to close it, so the rail
            // carries its own close button.
            props.inline === true && typeof props.onClose === 'function'
              ? h(KitButton, {
                type: 'button', className: 'md-rail-btn md-blank-close',
                title: format('previewClose'), 'aria-label': format('previewClose'),
                onClick: () => props.onClose(),
              }, annotIcon('M6 6l12 12M18 6 6 18'))
              : null)
          ),
          saveError === '' ? null : h('p', { className: 'md-alert-text', role: 'alert' }, saveError),
          notice === '' ? null : h('p', { className: 'md-blank-notice', role: 'status' }, notice),
          h('div', { className: 'md-blank-stage' },
            h('div', {
              className: 'md-blank-viewport',
              ref: viewportRef,
              'data-tool': tool,
              onPointerDown: down,
              onPointerMove: move,
              onPointerUp: up,
              onPointerCancel: up,
              onLostPointerCapture: endPan,
              onWheel: wheel,
              onContextMenu: event => event.preventDefault(),
            },
              view === null
                ? null
                : h('div', {
                  className: 'md-blank-world',
                  style: {
                    inset: 0,
                    width: `${frame.uw * BLANK_UNIT.width}px`,
                    height: `${frame.vh * BLANK_UNIT.height}px`,
                    transform: `scale(${view.zoom})`,
                    transformOrigin: '0 0',
                  },
                },
                  // Pasted images sit under the ink, like a printed picture the
                  // user wrote over. Selecting one shows its move/resize frame.
                  elements.some(entry => entry !== null && typeof entry === 'object' && entry.kind === 'image')
                    ? h('div', { className: 'md-blank-images' }, elements.map((entry, index) => {
                      if (entry === null || typeof entry !== 'object' || entry.kind !== 'image') return null
                      const box = imageBoxOf(entry, index)
                      const selected = selectedImage === index
                      return h('div', {
                        key: `blank-image-${index}`,
                        className: 'md-blank-image',
                        'data-selected': selected ? 'true' : undefined,
                        style: {
                          left: `${(box.x - frame.u0) * BLANK_UNIT.width}px`,
                          top: `${(box.y - frame.v0) * BLANK_UNIT.height}px`,
                          width: `${box.w * BLANK_UNIT.width}px`,
                          height: `${box.h * BLANK_UNIT.height}px`,
                        },
                        title: tool === '' ? format('blankImageHint') : undefined,
                        onPointerDown: event => beginImageMove(index, event),
                      },
                        h('img', { src: entry.src, alt: '', draggable: false }),
                        selected
                          ? h('span', { className: 'md-blank-image-tools' },
                            h('button', {
                              key: 'delete',
                              type: 'button',
                              className: 'md-blank-image-delete',
                              title: format('blankImageDelete'),
                              'aria-label': format('blankImageDelete'),
                              onPointerDown: event => event.stopPropagation(),
                              onClick: event => {
                                event.stopPropagation()
                                removeImage(index)
                              },
                            }, '×'),
                            h('span', {
                              key: 'resize',
                              className: 'md-blank-image-resize',
                              title: format('blankImageResize'),
                              'aria-hidden': true,
                              onPointerDown: event => beginImageResize(index, event),
                            }))
                          : null)
                    }))
                    : null,
                  // No paper: the blank is one endless canvas (2026-12-09, boss).
                  // Ink keeps its stored coordinates; the A4 page it used to sit
                  // on is no longer drawn, so nothing frames the drawing.
                  h(InkMarks, {
                    entries: elements,
                    paperInvert: inverted,
                    viewBox: `${frame.u0} ${frame.v0} ${frame.uw} ${frame.vh}`,
                    unit: { w: BLANK_UNIT.width, h: BLANK_UNIT.height, u0: frame.u0, v0: frame.v0 },
                    drag: noteDrag,
                    resize: noteResize === null ? null : { index: noteResize.index },
                    resizeEntry: noteResizeEntry,
                    hiddenNoteIndex: noteEdit === null ? -1 : noteEdit.index,
                    noteTitle: tool === '' ? `${format('annotMoveHint')} · ${format('annotTextEditHint')}` : undefined,
                    onNotePointerDown: tool === '' ? (index, event) => beginNoteMove(index, event) : undefined,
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
                          stroke: paperInkColor(draftStroke.color ?? color, inverted),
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
                        left: `${((Number(noteEdit.x) || 0) - frame.u0) * BLANK_UNIT.width}px`,
                        top: `${((Number(noteEdit.y) || 0) - frame.v0) * BLANK_UNIT.height}px`,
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
                ),
                noteSelection
            ),
            // The two lanes float over the sheet's edges, out of the flow: the
            // canvas keeps its size, the pen keeps the edges, and only the thumb
            // takes a press.
            scrollLaneOf('y'),
            scrollLaneOf('x')
          )
      )
      const painted = h(PaperInvertProvider, { value: inverted }, content)
      if (props.inline === true) {
        return h('div', { className: 'md-blank-inline' }, painted)
      }
      return h(KitModal, {
        title: blank.title === '' ? format('blankTitle') : `${format('blankTitle')} · ${blank.title}`,
        onClose: close,
        className: 'md-blank-modal',
        contentClassName: 'md-blank-content',
        children: painted,
        footer: [h(KitButton, { key: 'close', variant: 'ghost', onClick: close }, format('previewClose'))],
      })
    }

    /**
     * The chapter's blank sheet as a split-pane tab (P1.5b, 2026-12-09).
     *
     * One sheet per chapter, so the tab carries no id: this loader always shows
     * the newest sheet the Host lists. A chapter with no sheet yet shows one
     * 新建 button instead of an editor. The pane's tab strip owns closing, so
     * the sheet draws no close button here.
     * @param {{ bookId: string, code: string }} props - the chapter.
     * @returns {import('react').ReactElement} the editor, an empty state, or a loading/error row.
     */
    function BlankPane(props) {
      const [blank, setBlank] = useState(null)
      const [loaded, setLoaded] = useState(false)
      // Whether the chapter has a sheet at all: a failed fetch of an existing
      // sheet may not offer 新建, or the chapter would grow a second one.
      const [hasSheet, setHasSheet] = useState(false)
      const [error, setError] = useState('')
      const [creating, setCreating] = useState(false)
      const listPath = `blanks?book=${encodeURIComponent(props.bookId)}&code=${encodeURIComponent(props.code)}`
      useEffect(() => {
        let cancelled = false
        const load = async () => {
          setBlank(null)
          setLoaded(false)
          setHasSheet(false)
          setError('')
          try {
            const listed = await request('GET', listPath)
            const items = Array.isArray(listed.items) ? listed.items : []
            const latest = items[0]
            const id = latest !== null && latest !== undefined && typeof latest.id === 'string' ? latest.id : ''
            if (cancelled) return
            setHasSheet(id !== '')
            if (id !== '') {
              const payload = await request('GET', `${listPath}&id=${encodeURIComponent(id)}`)
              if (cancelled) return
              if (payload.blank !== null && typeof payload.blank === 'object') setBlank(payload.blank)
              else setError(format('blankLoadFailed'))
            }
            if (!cancelled) setLoaded(true)
          } catch (reason) {
            if (cancelled) return
            setLoaded(true)
            setError(`${format('blankLoadFailed')}：${errorText(reason)}`)
          }
        }
        void load()
        return () => { cancelled = true }
      }, [listPath])
      const create = async () => {
        if (creating) return
        setCreating(true)
        setError('')
        try {
          const payload = await request('POST', 'blanks', { book: props.bookId, code: props.code })
          if (payload.blank !== null && payload.blank !== undefined && typeof payload.blank === 'object') {
            setHasSheet(true)
            setBlank(payload.blank)
            window.dispatchEvent(new Event(BLANKS_CHANGED_EVENT))
          } else {
            setError(format('blankLoadFailed'))
          }
        } catch (reason) {
          setError(`${format('blankCreateFailed')}${errorText(reason)}`)
        } finally {
          setCreating(false)
        }
      }
      if (!loaded) {
        return h('div', { className: 'md-reader-state', role: 'status' }, format('loading'))
      }
      if (blank === null) {
        // An existing sheet that failed to load keeps its error and offers no
        // second sheet; only a chapter with no sheet at all gets 新建.
        if (hasSheet) {
          return h('div', { className: 'md-reader-state', role: 'alert' }, error === '' ? format('blankLoadFailed') : error)
        }
        return h('div', { className: 'md-pane-empty' },
          error === '' ? null : h('p', { className: 'md-alert-text', role: 'alert' }, error),
          h('button', {
            type: 'button',
            className: 'md-btn md-btn-small',
            disabled: creating,
            title: format('blankNewHint'),
            onClick: () => { void create() },
          }, creating ? format('creating') : `＋ ${format('blankNew')}`),
          error === '' ? h('span', { className: 'md-pane-empty-hint' }, format('blanksEmpty')) : null)
      }
      return h(BlankView, {
        blank,
        bookId: props.bookId,
        code: props.code,
        inline: true,
        onSaved: next => setBlank(next),
      })
    }

    // Compatibility helpers for the old note-only call sites/tests: the one
    // complete style record in settings/ink-style.js now owns these values.
    function readNoteFont() {
      return readInkStyle().noteStyle.fontFamily
    }

    function writeNoteFont(family) {
      if (typeof family === 'string') writeInkStyle({ noteStyle: { fontFamily: family } })
    }

    function readNoteSize() {
      return readInkStyle().noteStyle.fontSize
    }

    function writeNoteSize(size) {
      writeInkStyle({ noteStyle: { fontSize: size } })
    }

    function defaultNoteStyle() {
      return readInkStyle().noteStyle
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
     *   smoothLive?: boolean, sample?: Function, shapeTools?: string[],
     *   shapeDraftRef?: object,
     *   setShapeDraft?: Function, opacity?: number, flat?: boolean,
     *   aspect?: Function, onShape?: Function }} options - the gesture environment.
     * @returns {{ down: Function, move: Function, moveMany: Function, up: Function }} the gestures.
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
      // A live draft can show the same moving average the release commits, so
      // the stroke does not twitch when the pointer lifts. The reader keeps its
      // raw draft: only the blank sheet, which asked for it, opts in.
      const liveSmooth = options.smooth === true && options.smoothLive === true
      // The eraser wipes exactly what its pad covers, so it gets its own reach;
      // a selection press keeps the wider slack `hitTest` carries.
      const eraseHit = typeof options.eraseHit === 'function' ? options.eraseHit : hitTest
      const eraseAt = point => saveAnnots(strokesRef.current.filter(entry => !eraseHit(entry, point)))
      /**
       * Show the stroke as it is being drawn. The draft keeps the raw samples
       * (that is what the release stores) and only its published copy is
       * smoothed, so storage never carries two smoothed passes.
       * @returns {void}
       */
      const publishDraft = () => {
        const current = draftRef.current
        if (current === null) return
        setDraftStroke(liveSmooth ? { ...current, points: smoothStroke(current.points) } : current)
      }
      /**
       * Add the samples of one frame to the gesture in progress. A stroke keeps
       * every sample (that is what the coalesced events are for); the shape
       * draft and the eraser only need the newest position, and the eraser
       * wipes every sample of the frame in a single commit.
       * @param {Array<{ event: MouseEvent, point: number[] }>} items - the samples, oldest first.
       * @returns {boolean} whether the gesture consumed them.
       */
      const append = items => {
        if (tool === 'erase' && erasing.current) {
          const points = items.map(item => item.point)
          saveAnnots(strokesRef.current.filter(entry => !points.some(point => eraseHit(entry, point))))
          return true
        }
        if (shapeRef !== null && shapeRef.current !== null && setShapeDraft !== null) {
          const last = items[items.length - 1]
          shapeRef.current = { ...shapeRef.current, x1: last.point[0], y1: last.point[1] }
          setShapeDraft(shapeRef.current)
          return true
        }
        const current = draftRef.current
        if (current === null) return false
        const points = current.points.slice()
        for (const item of items) {
          const next = sample(item.event, item.point)
          const last = points[points.length - 1]
          if (last !== undefined && Math.hypot(next[0] - last[0], next[1] - last[1]) < 0.0025) continue
          points.push(next)
        }
        if (points.length === current.points.length) return true
        draftRef.current = { ...current, points }
        publishDraft()
        return true
      }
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
          publishDraft()
          return true
        },
        /**
         * @param {MouseEvent} event - pointer event.
         * @param {[number, number]} point - the point on the page.
         * @returns {boolean} whether the gesture consumed the move.
         */
        move(event, point) {
          return append([{ event, point }])
        },
        /**
         * The batch path: one pointer move can stand for several coalesced
         * samples, and a frame publishes them together.
         * @param {Array<{ event: MouseEvent, point: number[] }>} items - the samples, oldest first.
         * @returns {boolean} whether the gesture consumed them.
         */
        moveMany(items) {
          return Array.isArray(items) && items.length > 0 ? append(items) : false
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
  BLANK_PAN_STOP_SPEED,
  BLANK_SCROLL_LANE,
  BLANK_SCROLL_MIN_THUMB,
  ChapterBlanks,
  BlankPane,
  BlankView,
  readNoteFont,
  writeNoteFont,
  readNoteSize,
  writeNoteSize,
  clampNoteSize,
  defaultNoteStyle,
  SHAPE_TOOLS,
  createInkGestures,
  resizeNoteBox,
  snipImageOf,
  clampBlankView,
  blankScrollBars,
  blankScrollBox,
  blankScrollLane,
  blankScrollShift,
  blankScrollTrack,
  glideStep,
  panFlickSpeed,
  pointerSamples,
  zoomEaseStep,
  zoomFromWheel,
}
