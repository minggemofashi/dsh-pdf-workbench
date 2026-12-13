/**
 * The pen's stroke width and the eraser's pad size, kept as one remembered
 * record.
 *
 * They are the two numbers a reader adjusts once and expects to stay adjusted,
 * and both panes (the reader and the right-column preview) must agree on them:
 * one JSON key ({@link INK_STYLE_KEY}), read and written only through here, so
 * the literal never appears at a call site. Moving the pen slider writes at
 * once and never resets the eraser's pad, because a write merges into what is
 * stored; a mount reads the record back, so going to the shelf, closing the
 * reader or restarting starts from the last pen.
 * @module dsh-pdf-workbench/client/features/settings/ink-style
 */

import { useCallback, useEffect, useState } from '../../shared/react.js'
import { INK_STYLE_KEY } from '../../shared/storage-keys.js'

    /** The pen width the tools start with, in page pixels, and its slider's range. */
    const PEN_WIDTH = 2
    const PEN_WIDTH_MIN = 1
    const PEN_WIDTH_MAX = 10

    /**
     * The eraser's own pad, in page pixels. It used to borrow each stroke's
     * width, so a thin line was harder to erase than a thick one and the user
     * could not make the eraser bigger; the 8–40px slider is now the pad's only
     * source.
     */
    const ERASE_SIZE = 14
    const ERASE_SIZE_MIN = 8
    const ERASE_SIZE_MAX = 40

    /** @typedef {{ penWidth: number, eraseSize: number }} InkStyle */
    /** @typedef {{ penWidth?: number|string, eraseSize?: number|string }} InkPatch */

    /**
     * One whole number inside a range. Anything that is not a number at all
     * (a corrupt field, a value from before the key existed) keeps the default;
     * a number outside the range is clamped rather than rejected, because an
     * older build's slider may have been wider than this one's.
     * @param {unknown} value - the stored or proposed value.
     * @param {number} min - the slider's minimum.
     * @param {number} max - the slider's maximum.
     * @param {number} fallback - the default for a value that is not a number.
     * @returns {number} the value to use.
     */
    function clampInRange(value, min, max, fallback) {
      const number = Number(value)
      if (!Number.isFinite(number)) return fallback
      return Math.max(min, Math.min(max, Math.round(number)))
    }

    /**
     * @param {unknown} value - the proposed pen width.
     * @returns {number} an integer between 1 and 10.
     */
    function clampPenWidth(value) {
      return clampInRange(value, PEN_WIDTH_MIN, PEN_WIDTH_MAX, PEN_WIDTH)
    }

    /**
     * @param {unknown} value - the proposed eraser pad size.
     * @returns {number} an integer between 8 and 40.
     */
    function clampEraseSize(value) {
      return clampInRange(value, ERASE_SIZE_MIN, ERASE_SIZE_MAX, ERASE_SIZE)
    }

    /**
     * A fresh copy of the defaults: the record is state, so no two mounts share
     * one object.
     * @returns {InkStyle} the default pen and eraser.
     */
    function defaultInkStyle() {
      return { penWidth: PEN_WIDTH, eraseSize: ERASE_SIZE }
    }

    /**
     * A copy of one record.
     * @param {InkStyle} style - the record to copy.
     * @returns {InkStyle} an object the caller may keep.
     */
    function copyOf(style) {
      return { penWidth: style.penWidth, eraseSize: style.eraseSize }
    }

    /**
     * The last record this module read or wrote. It is the fallback when the
     * browser refuses `localStorage` (private mode, full quota): the choice then
     * lasts for this visit instead of snapping back at the next mount.
     * @type {InkStyle | null}
     */
    let inkMemory = null

    /**
     * Parse one stored body. A body that is not a JSON object — truncated, an
     * array, a bare number, an old non-JSON value — is no memory at all and
     * reads as the defaults; a missing field keeps its default while the other
     * one is honoured.
     * @param {string} raw - the stored string.
     * @returns {InkStyle} the usable record.
     */
    function parseInkStyle(raw) {
      /** @type {any} */
      let parsed = null
      try {
        parsed = JSON.parse(raw)
      } catch {
        return defaultInkStyle()
      }
      if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) return defaultInkStyle()
      return {
        penWidth: clampPenWidth(parsed.penWidth),
        eraseSize: clampEraseSize(parsed.eraseSize),
      }
    }

    /**
     * The last record known, copied: what a mount starts with when the key has
     * never been written.
     * @returns {InkStyle} the pen and the eraser.
     */
    function lastKnown() {
      return inkMemory === null ? defaultInkStyle() : copyOf(inkMemory)
    }

    /**
     * The pen width and eraser pad last read or written, clamped to the
     * sliders. Never throws: an unavailable storage or an unreadable body reads
     * as defaults.
     * @returns {InkStyle} the pen and the eraser.
     */
    function readInkStyle() {
      try {
        const raw = window.localStorage.getItem(INK_STYLE_KEY)
        if (raw !== null) {
          inkMemory = parseInkStyle(raw)
          return copyOf(inkMemory)
        }
      } catch {
        // storage unavailable: fall back to what this visit already knows
      }
      return lastKnown()
    }

    /**
     * The surfaces watching the record in this window. `storage` only fires in
     * *other* documents, and the reader and the preview are two components of
     * one bundle, so they share this list rather than a window event name —
     * a bundle-wide name would belong in `shared/events.js`'s registry, and this
     * value never leaves the bundle.
     * @type {Set<(style: InkStyle) => void>}
     */
    const inkStyleListeners = new Set()

    /**
     * Remember one patch of the record and tell every surface in this window.
     * The fields that the patch does not name are read back first, so moving the
     * pen slider never resets the eraser's pad and the two panes never overwrite
     * each other's choice.
     * @param {InkPatch} patch - the field or fields to change.
     * @returns {InkStyle} the record as stored (clamped).
     */
    function writeInkStyle(patch) {
      const current = readInkStyle()
      const next = {
        penWidth: patch.penWidth === undefined ? current.penWidth : clampPenWidth(patch.penWidth),
        eraseSize: patch.eraseSize === undefined ? current.eraseSize : clampEraseSize(patch.eraseSize),
      }
      inkMemory = next
      try {
        window.localStorage.setItem(INK_STYLE_KEY, JSON.stringify(next))
      } catch {
        // storage unavailable: the choice lasts for this visit
      }
      for (const listener of [...inkStyleListeners]) {
        try {
          listener(next)
        } catch {
          // one surface failing must not keep the other from following
        }
      }
      return next
    }

    /**
     * Follow the record while a component is mounted.
     * @param {(style: InkStyle) => void} listener - called with the stored record.
     * @returns {() => void} stop following.
     */
    function subscribeInkStyle(listener) {
      inkStyleListeners.add(listener)
      return () => {
        inkStyleListeners.delete(listener)
      }
    }

    /**
     * The shared pen width and eraser pad, plus a writer for either field.
     * @returns {[InkStyle, (patch: InkPatch) => InkStyle]} the record and its writer.
     */
    function useInkStyle() {
      const [style, setStyleState] = useState(readInkStyle)
      useEffect(() => {
        // A surface that moved the slider already holds the new value: only a
        // real change may re-render the other one.
        const follow = next => setStyleState(current => (
          current.penWidth === next.penWidth && current.eraseSize === next.eraseSize ? current : next
        ))
        const stop = subscribeInkStyle(follow)
        const onStorage = event => {
          if (event !== null && event !== undefined && event.key !== null && event.key !== INK_STYLE_KEY) return
          setStyleState(readInkStyle())
        }
        window.addEventListener('storage', onStorage)
        return () => {
          stop()
          window.removeEventListener('storage', onStorage)
        }
      }, [])
      const setStyle = useCallback(patch => {
        const written = writeInkStyle(patch)
        setStyleState(written)
        return written
      }, [])
      return [style, setStyle]
    }

export {
  PEN_WIDTH,
  PEN_WIDTH_MIN,
  PEN_WIDTH_MAX,
  ERASE_SIZE,
  ERASE_SIZE_MIN,
  ERASE_SIZE_MAX,
  clampPenWidth,
  clampEraseSize,
  readInkStyle,
  writeInkStyle,
  subscribeInkStyle,
  useInkStyle,
}
