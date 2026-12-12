/**
 * The heat map's per-library style: the cover label and the colour scale.
 *
 * Stored per library (`pdfdesk:heatmap-style:<libraryId>`) because every
 * library is its own calendar with its own notes; the retired machine-wide
 * `pdfdesk:heatmapLabel` is still read as the fallback for a library that has
 * no style of its own yet. A write pins the style for that library, including
 * an empty label, so clearing a label never resurrects the old global one.
 *
 * The card, the year dialog and the Settings row all read through this module,
 * so a change shows everywhere at once (`pdfdesk:heatmap-label` is the
 * broadcast event, kept because the name is a stored contract).
 * @module dsh-pdf-workbench/client/features/heatmap/style
 */

import { HEATMAP_LABEL_EVENT } from '../../shared/events.js'
import { normalizeHex } from '../../shared/color.js'
import { HEAT_DEFAULT_LEVELS, heatPaletteId, normalizeHeatLevels } from '../../shared/heat.js'
import { HEATMAP_LABEL_KEY, HEATMAP_STYLE_PREFIX } from '../../shared/storage-keys.js'
import { cleanHeatmapLabel } from '../shelf/view.js'
import { useEffect, useState } from '../../shared/react.js'

    /**
     * What a stored style (or a caller's patch) may carry before it is
     * sanitized: every field optional and unvalidated, because storage and the
     * Settings tab can hand anything.
     * @typedef {{ label?: unknown, palette?: unknown, customColor?: unknown, emojis?: unknown, levels?: unknown }} HeatmapStyleInput
     */

    /** What a library with nothing stored looks like: theme accent, no label. */
    const DEFAULT_HEATMAP_STYLE = Object.freeze({
      label: '',
      palette: 'default',
      customColor: '',
      emojis: Object.freeze(['', '', '', '', '', '']),
      levels: HEAT_DEFAULT_LEVELS,
    })

    /** The six painted levels (1 = lightest, 6 = strongest). */
    const HEATMAP_EMOJI_LEVELS = 6

    /**
     * The storage key for one library's style. The arch snapshot records the
     * call shape (`heatmapStyleKey(libraryId`) rather than a literal, so the
     * prefix itself stays in `shared/storage-keys.js`.
     * @param {unknown} libraryId - the active library id.
     * @returns {string} the key.
     */
    function heatmapStyleKey(libraryId) {
      return `${HEATMAP_STYLE_PREFIX}${typeof libraryId === 'string' ? libraryId : ''}`
    }

    /**
     * The machine-wide label written before styles were per library.
     * @returns {string} the cleaned label, '' when there is none.
     */
    function readLegacyHeatmapLabel() {
      try {
        const raw = window.localStorage.getItem(HEATMAP_LABEL_KEY)
        return typeof raw === 'string' ? cleanHeatmapLabel(raw) : ''
      } catch {
        return ''
      }
    }

    /**
     * Sanitize a stored style into the shape every reader expects.
     * @param {unknown} value - parsed storage (may be anything).
     * @param {string} fallbackLabel - the legacy label used when none is stored.
     * @returns {{ label: string, palette: string, customColor: string, emojis: readonly string[], levels: readonly number[] }} the style.
     */
    function resolveHeatmapStyle(value, fallbackLabel) {
      const source = value !== null && typeof value === 'object'
        ? /** @type {HeatmapStyleInput} */ (value)
        : {}
      const palette = heatPaletteId(source)
      const sourceEmojis = Array.isArray(source.emojis) ? source.emojis : []
      return {
        label: source.label === undefined
          ? (typeof fallbackLabel === 'string' ? fallbackLabel : '')
          : cleanHeatmapLabel(source.label),
        palette,
        customColor: palette === 'custom' ? normalizeHex(source.customColor) : '',
        // Six slots, one per painted level. An old style has none: cells keep
        // their plain colour, exactly like before this field existed.
        emojis: Array.from({ length: HEATMAP_EMOJI_LEVELS }, (_, index) => cleanHeatmapLabel(sourceEmojis[index] ?? '')),
        // Five cutoffs (levels 2-6), user-editable in Settings. A style stored
        // before this field existed normalises to the default scale.
        levels: normalizeHeatLevels(source.levels),
      }
    }

    /**
     * Read one library's heat-map style, with the legacy label as fallback.
     * @param {unknown} libraryId - the active library id.
     * @returns {{ label: string, palette: string, customColor: string, emojis: readonly string[], levels: readonly number[] }} the style.
     */
    function readHeatmapStyle(libraryId) {
      const fallbackLabel = readLegacyHeatmapLabel()
      try {
        const raw = window.localStorage.getItem(heatmapStyleKey(libraryId))
        if (typeof raw !== 'string' || raw === '') return { ...DEFAULT_HEATMAP_STYLE, label: fallbackLabel }
        let parsed = null
        try {
          parsed = JSON.parse(raw)
        } catch {
          parsed = null
        }
        return resolveHeatmapStyle(parsed, fallbackLabel)
      } catch {
        return { ...DEFAULT_HEATMAP_STYLE, label: fallbackLabel }
      }
    }

    /**
     * Store one library's style and tell every surface to re-read it.
     * @param {unknown} libraryId - the active library id.
     * @param {HeatmapStyleInput} style - `{ label, palette, customColor, emojis, levels }` (missing keys keep defaults).
     * @returns {{ label: string, palette: string, customColor: string, emojis: readonly string[], levels: readonly number[] }} what was stored.
     */
    function writeHeatmapStyle(libraryId, style) {
      const next = resolveHeatmapStyle(style, '')
      try {
        window.localStorage.setItem(heatmapStyleKey(libraryId), JSON.stringify(next))
      } catch {
        // A lost style is cosmetic; the calendar still draws in the theme accent.
      }
      try {
        if (typeof window !== 'undefined' && typeof Event === 'function') {
          window.dispatchEvent(new Event(HEATMAP_LABEL_EVENT))
        }
      } catch {
        // no window: a headless render only needed the stored value
      }
      return next
    }

    /**
     * Merge a patch into the library's current style and store the result.
     * @param {unknown} libraryId - the active library id.
     * @param {HeatmapStyleInput} patch - the keys to change (`label`, `palette`, `customColor`, `emojis`, `levels`).
     * @returns {{ label: string, palette: string, customColor: string, emojis: readonly string[], levels: readonly number[] }} the new style.
     */
    function changeHeatmapStyle(libraryId, patch) {
      const current = readHeatmapStyle(libraryId)
      const merged = { ...current, ...(patch !== null && typeof patch === 'object' ? patch : {}) }
      return writeHeatmapStyle(libraryId, merged)
    }

    /**
     * The live style of the active library: re-read on a library switch and on
     * the broadcast event, so the tile, the dialog and Settings never disagree.
     * @param {unknown} libraryId - the active library id.
     * @returns {{ label: string, palette: string, customColor: string, emojis: readonly string[], levels: readonly number[] }} the style.
     */
    function useHeatmapStyle(libraryId) {
      const [style, setStyle] = useState(() => readHeatmapStyle(libraryId))
      useEffect(() => {
        setStyle(readHeatmapStyle(libraryId))
      }, [libraryId])
      useEffect(() => {
        const sync = () => setStyle(readHeatmapStyle(libraryId))
        if (typeof window === 'undefined' || typeof window.addEventListener !== 'function') return undefined
        window.addEventListener(HEATMAP_LABEL_EVENT, sync)
        return () => window.removeEventListener(HEATMAP_LABEL_EVENT, sync)
      }, [libraryId])
      return style
    }

export {
  DEFAULT_HEATMAP_STYLE,
  HEATMAP_EMOJI_LEVELS,
  changeHeatmapStyle,
  heatmapStyleKey,
  readHeatmapStyle,
  readLegacyHeatmapLabel,
  resolveHeatmapStyle,
  useHeatmapStyle,
  writeHeatmapStyle,
}
