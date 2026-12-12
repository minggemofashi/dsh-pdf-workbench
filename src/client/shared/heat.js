/**
 * The study heat map's scale: minutes to a level, a level to a colour, and
 * the per-day key the journal and the cards agree on.
 *
 * Pure: no storage, no React. The shelf card, the year dialog and the journal
 * quick entry all read the same scale so one minute never shows two colours.
 *
 * The scale's colour is a per-library style (`features/heatmap/style.js`):
 * `{ palette, customColor }`, where `palette` is one of `HEAT_PALETTES` or
 * `custom`. A missing style keeps the historical theme-accent output byte for
 * byte — `heatColor(level)` and `heatColor(level, { palette: 'default' })` are
 * the same string.
 * @module dsh-pdf-workbench/client/shared/heat
 */

import { normalizeHex } from './color.js'

    /**
     * The named scales. `default` follows the theme accent (`--pdf-accent`),
     * the rest are fixed colours so a library keeps its identity in light and
     * dark mode alike.
     */
    const HEAT_PALETTES = Object.freeze({
      default: 'var(--pdf-accent)',
      green: '#3f9c5a',
      orange: '#d9822b',
      purple: '#7c5cd6',
      red: '#c83f3f',
    })

    /** The palette ids in the order the settings row draws them. */
    const HEAT_PALETTE_IDS = Object.freeze(['default', 'green', 'orange', 'purple', 'red'])

    /**
     * Where levels 2-6 start, in minutes. Level 1 is "some minutes, below the
     * second cutoff". A library may override these in Settings; the defaults
     * are the historical scale (10/20/30/60/120), so an old style is unchanged.
     */
    const HEAT_DEFAULT_LEVELS = Object.freeze([10, 20, 30, 60, 120])

    /**
     * Sanitize a user-edited scale: five cutoffs in minutes, strictly ascending.
     * A missing/blank/bad slot falls back to the default; a cutoff that is not
     * above the previous one is pushed just above it, so the six bands always
     * exist and never invert.
     * @param {unknown} value - stored array (may be anything).
     * @returns {number[]} the five cutoffs.
     */
    function normalizeHeatLevels(value) {
      const source = Array.isArray(value) ? value : []
      const out = HEAT_DEFAULT_LEVELS.slice()
      for (let index = 0; index < out.length; index += 1) {
        const minutes = Math.round(Number(source[index]))
        if (Number.isFinite(minutes) && minutes >= 1) out[index] = minutes
      }
      for (let index = 1; index < out.length; index += 1) {
        if (out[index] <= out[index - 1]) out[index] = out[index - 1] + 1
      }
      return out
    }

    /**
     * Level 0-6 for one day's study minutes. Shared by the shelf card and the
     * year dialog so both paint the same day with the same weight.
     * @param {unknown} minutes - recorded minutes.
     * @param {unknown} [levels] - the library's five cutoffs; omitted means the default scale.
     * @returns {number} 0 (none) through 6 (the last band and above).
     */
    function heatLevel(minutes, levels) {
      const value = Number(minutes) || 0
      if (value <= 0) return 0
      const scale = normalizeHeatLevels(levels)
      for (let index = 0; index < scale.length; index += 1) {
        if (value < scale[index]) return index + 1
      }
      return 6
    }

    /**
     * Which named scale a stored style resolves to. An unknown palette id — or
     * `custom` without a usable colour — falls back to `default`, so old or
     * hand-edited values never blank the calendar.
     * @param {unknown} style - a stored `{ palette, customColor }` (may be missing).
     * @returns {string} one of `HEAT_PALETTE_IDS` or `custom`.
     */
    function heatPaletteId(style) {
      const record = style !== null && typeof style === 'object'
        ? /** @type {{ palette?: unknown, customColor?: unknown }} */ (style)
        : {}
      const stored = typeof record.palette === 'string'
        ? record.palette
        : ''
      if (stored === 'custom') return normalizeHex(record.customColor) === '' ? 'default' : 'custom'
      return HEAT_PALETTES[stored] === undefined ? 'default' : stored
    }

    /**
     * The colour one level is mixed from.
     * @param {unknown} style - a stored `{ palette, customColor }` (may be missing).
     * @returns {string} a CSS colour: a theme variable or `#rrggbb`.
     */
    function heatBaseColor(style) {
      const id = heatPaletteId(style)
      const record = style !== null && typeof style === 'object'
        ? /** @type {{ palette?: unknown, customColor?: unknown }} */ (style)
        : {}
      return id === 'custom' ? normalizeHex(record.customColor) : HEAT_PALETTES[id]
    }

    /**
     * Background for one heat level. Only design-system tokens; level 0 is a
     * barely-there wash, levels 1-6 grow toward the scale's colour.
     * @param {number} level - 0-6.
     * @param {{ palette?: string, customColor?: string }} [style] - the library's scale; omitted means the theme accent.
     * @returns {string} a CSS colour.
     */
    function heatColor(level, style) {
      const value = Math.max(0, Math.min(6, Math.round(Number(level) || 0)))
      return value === 0
        ? 'color-mix(in srgb, var(--pdf-text) 8%, transparent)'
        : `color-mix(in srgb, ${heatBaseColor(style)} ${12 + value * 14}%, transparent)`
    }

    /**
     * Local Y-M-D key used by the study clock's `days` map.
     * @param {Date} date - a local date.
     * @returns {string} `YYYY-MM-DD`.
     */
    function heatDateKey(date) {
      return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
    }

export {
  HEAT_DEFAULT_LEVELS,
  HEAT_PALETTES,
  HEAT_PALETTE_IDS,
  heatBaseColor,
  heatColor,
  heatDateKey,
  heatLevel,
  heatPaletteId,
  normalizeHeatLevels,
}
