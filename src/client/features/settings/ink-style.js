/**
 * Annotation style preferences, kept as one remembered record.
 *
 * One edit is meant to follow the reader everywhere: pen ink and width,
 * highlighter form/ink/width, the eraser pad and the next text box's complete
 * style live together under {@link INK_STYLE_KEY}. The reader, the right
 * preview and a blank sheet read and write this same record, so changing the
 * font size in one place never leaves another surface on its old value.
 *
 * The former single-purpose keys (`NOTE_FONT_KEY`, `NOTE_SIZE_KEY`,
 * `HIGHLIGHT_WIDTH_KEY`) remain read-only fallbacks from older builds. A write
 * stores the full record under the one key, merging fields so changing one
 * control never resets the others.
 * @module dsh-pdf-workbench/client/features/settings/ink-style
 */

import {
  HIGHLIGHT_COLORS, HIGHLIGHT_WIDTH, NOTE_SIZES, NOTE_SIZE_MAX, NOTE_SIZE_MIN, clampHighlightWidth,
} from '../ink/controls.js'
import { NOTE_FONTS, normalizeHex } from '../ink/marks.js'
import { useCallback, useEffect, useState } from '../../shared/react.js'
import { HIGHLIGHT_WIDTH_KEY, INK_STYLE_KEY, NOTE_FONT_KEY, NOTE_SIZE_KEY } from '../../shared/storage-keys.js'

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

    const DEFAULT_PEN_COLOR = '#1f1f1f'
    const DEFAULT_HIGHLIGHT_COLOR = HIGHLIGHT_COLORS[0]
    const DEFAULT_NOTE_COLOR = '#1f1f1f'
    const NOTE_ALIGNMENTS = ['left', 'center', 'right']

    /** @typedef {{ fontSize: number, fontFamily: string, color: string, textAlign: string, fontWeight: string, fontStyle: string }} NoteStyle */
    /** @typedef {{ penWidth: number, eraseSize: number, penColor: string, highlight: boolean, highlightColor: string, highlightWidth: number, noteStyle: NoteStyle }} InkStyle */
    /** @typedef {{ penWidth?: number|string, eraseSize?: number|string, penColor?: unknown, highlight?: unknown, highlightColor?: unknown, highlightWidth?: number|string, noteStyle?: object }} InkPatch */

    /**
     * One whole number inside a range. Anything that is not a number at all
     * (a corrupt field, a value from before the key existed) keeps the fallback;
     * a number outside the range is clamped rather than rejected, because an
     * older build's slider may have been wider than this one's.
     * @param {unknown} value - the stored or proposed value.
     * @param {number} min - the slider's minimum.
     * @param {number} max - the slider's maximum.
     * @param {number} fallback - the value for an unreadable input.
     * @returns {number} the value to use.
     */
    function clampInRange(value, min, max, fallback) {
      const number = Number(value)
      if (value === null || value === '' || typeof value === 'boolean' || !Number.isFinite(number)) return fallback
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
     * Clamp a note-text size to the shared slider range.
     * @param {unknown} value - the stored or proposed size in screen pixels.
     * @param {number} [fallback] - value for an unreadable input.
     * @returns {number} an integer between 12 and 48.
     */
    function clampNoteSize(value, fallback = NOTE_SIZES[0]) {
      return clampInRange(value, NOTE_SIZE_MIN, NOTE_SIZE_MAX, fallback)
    }

    /**
     * A fresh copy of the style defaults: the record is state, so no two
     * mounts share one object.
     * @returns {InkStyle} the default tool styles.
     */
    function defaultInkStyle() {
      return {
        penWidth: PEN_WIDTH,
        eraseSize: ERASE_SIZE,
        penColor: DEFAULT_PEN_COLOR,
        highlight: false,
        highlightColor: DEFAULT_HIGHLIGHT_COLOR,
        highlightWidth: HIGHLIGHT_WIDTH,
        noteStyle: defaultNoteStyle(),
      }
    }

    /**
     * The style a new note starts with, before any user preference is applied.
     * @returns {NoteStyle} the default note style.
     */
    function defaultNoteStyle() {
      return {
        fontSize: NOTE_SIZES[0],
        fontFamily: 'normal',
        color: DEFAULT_NOTE_COLOR,
        textAlign: 'left',
        fontWeight: 'normal',
        fontStyle: 'normal',
      }
    }

    /**
     * A copy of one record, including its nested note style.
     * @param {InkStyle} style - the record to copy.
     * @returns {InkStyle} an object the caller may keep.
     */
    function copyOf(style) {
      return {
        penWidth: style.penWidth,
        eraseSize: style.eraseSize,
        penColor: style.penColor,
        highlight: style.highlight,
        highlightColor: style.highlightColor,
        highlightWidth: style.highlightWidth,
        noteStyle: { ...style.noteStyle },
      }
    }

    /**
     * Whether two records are the same, field for field.
     * @param {InkStyle} left - one record.
     * @param {InkStyle} right - another record.
     * @returns {boolean} true when nothing would change on screen.
     */
    function sameInkStyle(left, right) {
      return left.penWidth === right.penWidth
        && left.eraseSize === right.eraseSize
        && left.penColor === right.penColor
        && left.highlight === right.highlight
        && left.highlightColor === right.highlightColor
        && left.highlightWidth === right.highlightWidth
        && left.noteStyle.fontSize === right.noteStyle.fontSize
        && left.noteStyle.fontFamily === right.noteStyle.fontFamily
        && left.noteStyle.color === right.noteStyle.color
        && left.noteStyle.textAlign === right.noteStyle.textAlign
        && left.noteStyle.fontWeight === right.noteStyle.fontWeight
        && left.noteStyle.fontStyle === right.noteStyle.fontStyle
    }

    /**
     * A stored hex colour, or the fallback when the value is not a colour.
     * @param {unknown} value - stored or proposed colour.
     * @param {string} fallback - colour to keep for an unreadable value.
     * @returns {string} a lowercase `#rrggbb` colour.
     */
    function normalizeInkColor(value, fallback) {
      return normalizeHex(value) ?? fallback
    }

    /**
     * One choice from an allow-list, or the fallback.
     * @param {unknown} value - stored or proposed choice.
     * @param {string[]} allowed - the accepted values.
     * @param {string} fallback - value to keep otherwise.
     * @returns {string} the accepted value.
     */
    function normalizeChoice(value, allowed, fallback) {
      return typeof value === 'string' && allowed.includes(value) ? value : fallback
    }

    /**
     * Fill every missing or unreadable note-style field from a fallback.
     * @param {unknown} raw - a stored or proposed note style.
     * @param {NoteStyle} fallback - the complete style to fall back to.
     * @returns {NoteStyle} a complete, valid note style.
     */
    function normalizeNoteStyle(raw, fallback) {
      const source = raw !== null && typeof raw === 'object' && !Array.isArray(raw) ? raw : {}
      const base = fallback ?? defaultNoteStyle()
      return {
        fontSize: normalizeNumberField(source.fontSize, value => clampNoteSize(value, base.fontSize), base.fontSize),
        fontFamily: source.fontFamily === undefined
          ? base.fontFamily
          : normalizeChoice(source.fontFamily, Object.keys(NOTE_FONTS), base.fontFamily),
        color: source.color === undefined ? base.color : normalizeInkColor(source.color, base.color),
        textAlign: source.textAlign === undefined
          ? base.textAlign
          : normalizeChoice(source.textAlign, NOTE_ALIGNMENTS, base.textAlign),
        fontWeight: source.fontWeight === undefined
          ? base.fontWeight
          : normalizeChoice(source.fontWeight, ['normal', 'bold'], base.fontWeight),
        fontStyle: source.fontStyle === undefined
          ? base.fontStyle
          : normalizeChoice(source.fontStyle, ['normal', 'italic'], base.fontStyle),
      }
    }

    /**
     * Apply one numeric normalizer only when a field is present.
     * @param {unknown} value - the stored field.
     * @param {(value: unknown) => number} normalize - normalizer for a present field.
     * @param {number} fallback - value for a missing field.
     * @returns {number} the field to use.
     */
    function normalizeNumberField(value, normalize, fallback) {
      return value === undefined ? fallback : normalize(value)
    }

    /** Read one legacy plain-string preference without throwing. */
    function readLegacyFont() {
      try {
        return window.localStorage.getItem(NOTE_FONT_KEY)
      } catch {
        return null
      }
    }

    function readLegacySize() {
      try {
        return window.localStorage.getItem(NOTE_SIZE_KEY)
      } catch {
        return null
      }
    }

    function readLegacyHighlightWidth() {
      try {
        return window.localStorage.getItem(HIGHLIGHT_WIDTH_KEY)
      } catch {
        return null
      }
    }

    /** Read one legacy numeric preference without throwing. */
    function legacyNumber(raw) {
      if (raw === null || raw === '') return null
      const number = Number(raw)
      return Number.isFinite(number) ? number : null
    }

    /**
     * The defaults with the old single-purpose keys applied for fields the new
     * record does not carry yet. This is what upgrades an existing profile
     * without rewriting or deleting its old keys.
     * @returns {InkStyle} the migrated fallback record.
     */
    function legacyInkStyle() {
      const style = defaultInkStyle()
      const font = readLegacyFont()
      if (font !== null && NOTE_FONTS[font] !== undefined) style.noteStyle.fontFamily = font
      const size = legacyNumber(readLegacySize())
      if (size !== null) style.noteStyle.fontSize = clampNoteSize(size, style.noteStyle.fontSize)
      const highlightWidth = legacyNumber(readLegacyHighlightWidth())
      if (highlightWidth !== null) style.highlightWidth = clampHighlightWidth(highlightWidth)
      return style
    }

    /**
     * The last record this module read or wrote. It is the fallback when the
     * browser refuses `localStorage` (private mode, full quota): the choice then
     * lasts for this visit instead of snapping back at the next mount.
     * @type {InkStyle | null}
     */
    let inkMemory = null

    /**
     * Parse one stored body against the migrated defaults. A body that is not a
     * JSON object — truncated, an array, a bare number, an old non-JSON value —
     * falls back whole; a missing field keeps the default or legacy value while
     * the fields that are present are honoured and clamped.
     * @param {string} raw - the stored string.
     * @param {InkStyle} fallback - complete defaults to fill missing fields.
     * @returns {InkStyle} the usable record.
     */
    function parseInkStyle(raw, fallback) {
      /** @type {any} */
      let parsed = null
      try {
        parsed = JSON.parse(raw)
      } catch {
        return copyOf(fallback)
      }
      if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) return copyOf(fallback)
      const base = fallback ?? defaultInkStyle()
      return {
        penWidth: parsed.penWidth === undefined ? base.penWidth : clampPenWidth(parsed.penWidth),
        eraseSize: parsed.eraseSize === undefined ? base.eraseSize : clampEraseSize(parsed.eraseSize),
        penColor: parsed.penColor === undefined ? base.penColor : normalizeInkColor(parsed.penColor, base.penColor),
        highlight: parsed.highlight === undefined ? base.highlight : parsed.highlight === true,
        highlightColor: parsed.highlightColor === undefined
          ? base.highlightColor
          : normalizeInkColor(parsed.highlightColor, base.highlightColor),
        highlightWidth: parsed.highlightWidth === undefined ? base.highlightWidth : clampHighlightWidth(parsed.highlightWidth),
        noteStyle: normalizeNoteStyle(parsed.noteStyle, base.noteStyle),
      }
    }

    /**
     * The last record known, copied: what a mount starts with when storage is
     * unavailable.
     * @returns {InkStyle} the full annotation style.
     */
    function lastKnown() {
      return inkMemory === null ? legacyInkStyle() : copyOf(inkMemory)
    }

    /**
     * The full annotation style last read or written, normalized. Never throws:
     * unavailable storage or an unreadable body reads a complete usable record.
     * @returns {InkStyle} the full annotation style.
     */
    function readInkStyle() {
      let raw = null
      try {
        raw = window.localStorage.getItem(INK_STYLE_KEY)
      } catch {
        return lastKnown()
      }
      if (raw !== null) {
        inkMemory = parseInkStyle(raw, legacyInkStyle())
        return copyOf(inkMemory)
      }
      if (inkMemory !== null) return copyOf(inkMemory)
      inkMemory = legacyInkStyle()
      return copyOf(inkMemory)
    }

    /**
     * The surfaces watching the record in this window. `storage` only fires in
     * *other* documents, and the reader, preview and blank sheet are components
     * of one bundle, so they share this list rather than a window event name.
     * @type {Set<(style: InkStyle) => void>}
     */
    const inkStyleListeners = new Set()

    /**
     * Remember one patch of the record and tell every surface in this window.
     * The fields that the patch does not name are read back first, so moving the
     * pen slider never resets the eraser's pad, pen ink, highlighter or note
     * style, and the panes never overwrite each other's choice.
     * @param {InkPatch} patch - the field or fields to change.
     * @returns {InkStyle} the record as stored (normalized).
     */
    function writeInkStyle(patch) {
      const current = readInkStyle()
      const next = copyOf(current)
      if (patch !== null && patch !== undefined && typeof patch === 'object') {
        if (patch.penWidth !== undefined) next.penWidth = clampPenWidth(patch.penWidth)
        if (patch.eraseSize !== undefined) next.eraseSize = clampEraseSize(patch.eraseSize)
        if (patch.penColor !== undefined) next.penColor = normalizeInkColor(patch.penColor, current.penColor)
        if (patch.highlight !== undefined) next.highlight = patch.highlight === true
        if (patch.highlightColor !== undefined) {
          next.highlightColor = normalizeInkColor(patch.highlightColor, current.highlightColor)
        }
        if (patch.highlightWidth !== undefined) next.highlightWidth = clampHighlightWidth(patch.highlightWidth)
        if (patch.noteStyle !== undefined) next.noteStyle = normalizeNoteStyle(patch.noteStyle, current.noteStyle)
      }
      inkMemory = copyOf(next)
      try {
        window.localStorage.setItem(INK_STYLE_KEY, JSON.stringify(next))
      } catch {
        // storage unavailable: the choice lasts for this visit
      }
      for (const listener of [...inkStyleListeners]) {
        try {
          listener(copyOf(next))
        } catch {
          // one surface failing must not keep the others from following
        }
      }
      return copyOf(next)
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
     * The shared annotation style, plus a writer for any field.
     * @returns {[InkStyle, (patch: InkPatch) => InkStyle]} the record and its writer.
     */
    function useInkStyle() {
      const [style, setStyleState] = useState(readInkStyle)
      useEffect(() => {
        // A surface that moved a control already holds the new value: only a
        // real change may re-render the other one.
        const follow = next => setStyleState(current => (sameInkStyle(current, next) ? current : next))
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
  DEFAULT_PEN_COLOR,
  DEFAULT_HIGHLIGHT_COLOR,
  DEFAULT_NOTE_COLOR,
  clampPenWidth,
  clampEraseSize,
  clampNoteSize,
  defaultInkStyle,
  defaultNoteStyle,
  normalizeNoteStyle,
  copyOf,
  sameInkStyle,
  parseInkStyle,
  readInkStyle,
  writeInkStyle,
  subscribeInkStyle,
  useInkStyle,
}
