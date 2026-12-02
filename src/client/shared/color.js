/**
 * Colour maths for the reusable colour field: hex parsing, HSV/HSL-free
 * conversions and the spellings the field's inputs show.
 *
 * Pure: no DOM, no storage, no React, so the wheel, the heat map palette and
 * any later colour surface share exactly one conversion.
 * @module dsh-pdf-workbench/client/shared/color
 */

    /** `#abc` or `#aabbcc`, with or without the hash. */
    const HEX_PATTERN = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/iu

    /**
     * Clamp a number, treating "not a number" as the lower bound.
     * @param {unknown} value - anything numeric.
     * @param {number} min - lower bound.
     * @param {number} max - upper bound.
     * @returns {number} a finite value inside the bounds.
     */
    function clampColorNumber(value, min, max) {
      const number = Number(value)
      if (!Number.isFinite(number)) return min
      return Math.min(max, Math.max(min, number))
    }

    /**
     * Accept the hex spellings people type and return one canonical form.
     * @param {unknown} value - text such as `#abc`, `abc` or `#AABBCC`.
     * @returns {string} `#rrggbb` lower case, or '' when it is not a hex colour.
     */
    function normalizeHex(value) {
      const text = typeof value === 'string' ? value.trim() : ''
      const match = HEX_PATTERN.exec(text)
      if (match === null) return ''
      const digits = match[1].toLowerCase()
      const full = digits.length === 3
        ? digits.split('').map(char => char + char).join('')
        : digits
      return `#${full}`
    }

    /**
     * Split a hex colour into 0-255 channels.
     * @param {unknown} value - any accepted hex spelling.
     * @returns {{ r: number, g: number, b: number } | null} the channels, or null.
     */
    function hexToRgb(value) {
      const hex = normalizeHex(value)
      if (hex === '') return null
      return {
        r: parseInt(hex.slice(1, 3), 16),
        g: parseInt(hex.slice(3, 5), 16),
        b: parseInt(hex.slice(5, 7), 16),
      }
    }

    /**
     * Join 0-255 channels into a canonical hex colour.
     * @param {unknown} r - red.
     * @param {unknown} g - green.
     * @param {unknown} b - blue.
     * @returns {string} `#rrggbb`.
     */
    function rgbToHex(r, g, b) {
      const parts = [r, g, b].map(channel => Math.round(clampColorNumber(channel, 0, 255))
        .toString(16)
        .padStart(2, '0'))
      return `#${parts.join('')}`
    }

    /**
     * Convert RGB to HSV. Hue is degrees, saturation and value are 0-1.
     * @param {unknown} r - red 0-255.
     * @param {unknown} g - green 0-255.
     * @param {unknown} b - blue 0-255.
     * @returns {{ h: number, s: number, v: number }} the HSV triple.
     */
    function rgbToHsv(r, g, b) {
      const red = clampColorNumber(r, 0, 255) / 255
      const green = clampColorNumber(g, 0, 255) / 255
      const blue = clampColorNumber(b, 0, 255) / 255
      const max = Math.max(red, green, blue)
      const min = Math.min(red, green, blue)
      const delta = max - min
      let hue = 0
      if (delta > 0) {
        if (max === red) hue = ((green - blue) / delta) % 6
        else if (max === green) hue = (blue - red) / delta + 2
        else hue = (red - green) / delta + 4
        hue *= 60
        if (hue < 0) hue += 360
      }
      return { h: hue, s: max === 0 ? 0 : delta / max, v: max }
    }

    /**
     * Convert HSV to RGB.
     * @param {unknown} h - hue in degrees (any value; wrapped).
     * @param {unknown} s - saturation 0-1.
     * @param {unknown} v - value 0-1.
     * @returns {{ r: number, g: number, b: number }} 0-255 channels.
     */
    function hsvToRgb(h, s, v) {
      const rawHue = Number(h)
      const hue = (((Number.isFinite(rawHue) ? rawHue : 0) % 360) + 360) % 360
      const saturation = clampColorNumber(s, 0, 1)
      const value = clampColorNumber(v, 0, 1)
      const chroma = value * saturation
      const segment = hue / 60
      const second = chroma * (1 - Math.abs((segment % 2) - 1))
      let red = 0
      let green = 0
      let blue = 0
      if (segment < 1) { red = chroma; green = second }
      else if (segment < 2) { red = second; green = chroma }
      else if (segment < 3) { green = chroma; blue = second }
      else if (segment < 4) { green = second; blue = chroma }
      else if (segment < 5) { red = second; blue = chroma }
      else { red = chroma; blue = second }
      const offset = value - chroma
      return {
        r: Math.round((red + offset) * 255),
        g: Math.round((green + offset) * 255),
        b: Math.round((blue + offset) * 255),
      }
    }

    /**
     * Hex to HSV in one step.
     * @param {unknown} value - any accepted hex spelling.
     * @returns {{ h: number, s: number, v: number } | null} the HSV triple, or null.
     */
    function hexToHsv(value) {
      const rgb = hexToRgb(value)
      return rgb === null ? null : rgbToHsv(rgb.r, rgb.g, rgb.b)
    }

    /**
     * HSV to a canonical hex colour.
     * @param {unknown} h - hue degrees.
     * @param {unknown} s - saturation 0-1.
     * @param {unknown} v - value 0-1.
     * @returns {string} `#rrggbb`.
     */
    function hsvToHex(h, s, v) {
      const rgb = hsvToRgb(h, s, v)
      return rgbToHex(rgb.r, rgb.g, rgb.b)
    }

export {
  clampColorNumber,
  hexToHsv,
  hexToRgb,
  hsvToHex,
  hsvToRgb,
  normalizeHex,
  rgbToHex,
  rgbToHsv,
}
