/**
 * Paper enhancement: the filter levels that make a washed-out scan readable.
 *
 * A level belongs to one chapter (remembered locally, broadcast on
 * `pdfdesk:enhance`) so a clean vector page never inherits a scanned book's
 * setting; the SVG filter defs live here too.
 * @module dsh-pdf-workbench/client/features/reader/enhance
 */

import { ENHANCE_EVENT } from '../../shared/events.js'
import { ENHANCE_KEY_PREFIX } from '../../shared/storage-keys.js'
import { h, useCallback, useEffect, useState } from '../../shared/react.js'

    /**
     * Some scans put grey type on grey paper. Contrast cannot fix that: it
     * stretches around mid-grey, so both the paper and the ink move together.
     * An S-curve with real black and white points pushes the paper down and the
     * ink up instead, and it is applied only to near-grey pixels, so a coloured
     * illustration keeps its colours in every level. The level belongs to one
     * chapter, so a clean vector page never inherits a scanned book's setting.
     */
    const ENHANCE_LEVELS = ['off', 'soft', 'clear', 'ink']

    // These scans are white-paper pages (the paper sits at 0.00 after inversion)
    // whose type ranges from solid black to a faint 0.35-0.45. A curve with a toe
    // or a high black point eats the antialiased stroke edges and the text stops
    // being readable, so every level is a straight gain with the black point at
    // 0.02 (just enough to kill paper speckles) and a different slope. That keeps
    // edge pixels proportional while lifting faint type toward white.
    const ENHANCE_BLACK = 0.02

    const ENHANCE_CURVES = {
      soft: { slope: 1.3 },
      clear: { slope: 1.9 },
      ink: { slope: 2.8 },
    }

    // Day paper needs the opposite curve. The page is white and the type is
    // dark, so a gain around mid-grey would bleach the paper instead of showing
    // anything: the contrast is taken around a high pivot instead, which pushes
    // ink down, keeps 0.8+ (paper and light rules) near white, and makes the
    // antialiased edge of every stroke steeper, so type reads bolder. The
    // levels share the names of the inverted ones: one choice per chapter, two
    // renderings, and the paper switch decides which one is in force.
    const DAY_CURVES = {
      soft: { slope: 1.12, pivot: 0.8 },
      clear: { slope: 1.25, pivot: 0.82 },
      ink: { slope: 1.45, pivot: 0.85 },
    }

    /**
     * The linear transfer a day level uses: contrast around its pivot.
     * @param {string} level - 'soft' | 'clear' | 'ink'.
     * @returns {{ slope: string, intercept: string }} the feFunc attributes.
     */
    function dayTransfer(level) {
      const curve = DAY_CURVES[level] ?? DAY_CURVES.soft
      return {
        slope: String(curve.slope),
        intercept: String(-curve.slope * curve.pivot + curve.pivot),
      }
    }

    /**
     * The linear transfer a level uses: black point ENHANCE_BLACK, gain = slope.
     * @param {string} level - 'soft' | 'clear' | 'ink'.
     * @returns {{ slope: string, intercept: string }} the feFunc attributes.
     */
    function enhanceTransfer(level) {
      const slope = (ENHANCE_CURVES[level] ?? ENHANCE_CURVES.soft).slope
      return { slope: String(slope), intercept: String(-slope * ENHANCE_BLACK) }
    }

    /**
     * One of the four enhancement levels; anything unknown means "off".
     * @param {*} value - the proposed level.
     * @returns {string} 'off' | 'soft' | 'clear' | 'ink'.
     */
    function normalizeEnhance(value) {
      return typeof value === 'string' && ENHANCE_LEVELS.includes(value) ? value : 'off'
    }

    /**
     * Whether a level is actually in force. Both papers can render a level now:
     * inverted paper uses the inverting filters, normal paper the day filters,
     * and the mode decides which family is drawn, not whether it applies.
     * @param {string} level - the stored level.
     * @returns {boolean} true when the level should be applied.
     */
    function enhActive(level) {
      return normalizeEnhance(level) !== 'off'
    }

    /**
     * The localStorage key for one chapter's text enhancement.
     * @param {string} bookId - the book id.
     * @param {string} code - the chapter code.
     * @returns {string} the storage key.
     */
    function chapterEnhanceKey(bookId, code) {
      return `${ENHANCE_KEY_PREFIX}${encodeURIComponent(String(bookId ?? ''))}:${encodeURIComponent(String(code ?? ''))}`
    }

    /**
     * The remembered enhancement level for one chapter.
     * @param {string} bookId - the book id.
     * @param {string} code - the chapter code.
     * @returns {string} the level ('off' when nothing is stored).
     */
    function readChapterEnhance(bookId, code) {
      try {
        return normalizeEnhance(window.localStorage.getItem(chapterEnhanceKey(bookId, code)))
      } catch {
        return 'off'
      }
    }

    /**
     * Remember one chapter's enhancement and tell the other surface.
     * @param {string} bookId - the book id.
     * @param {string} code - the chapter code.
     * @param {string} value - the proposed level.
     * @returns {string} the stored level.
     */
    function writeChapterEnhance(bookId, code, value) {
      const next = normalizeEnhance(value)
      try {
        if (next === 'off') window.localStorage.removeItem(chapterEnhanceKey(bookId, code))
        else window.localStorage.setItem(chapterEnhanceKey(bookId, code), next)
      } catch {
        // storage unavailable: the choice lasts for this visit
      }
      try {
        window.dispatchEvent(new CustomEvent(ENHANCE_EVENT, {
          detail: { bookId, code, enhance: next },
        }))
      } catch {
        // a host without CustomEvent: the next mount reads the stored value
      }
      return next
    }

    /**
     * One chapter's enhancement plus its setter; both paper surfaces call this
     * so a level changed in the reader shows up in the right preview at once.
     * @param {string} bookId - the book id.
     * @param {string} code - the chapter code.
     * @returns {[string, Function]} the level and a setter.
     */
    function useChapterEnhance(bookId, code) {
      const [value, setValue] = useState(() => readChapterEnhance(bookId, code))
      useEffect(() => {
        setValue(readChapterEnhance(bookId, code))
        const reread = () => setValue(readChapterEnhance(bookId, code))
        const onEvent = event => {
          const detail = event === null || event === undefined ? null : event.detail
          if (detail !== null && detail !== undefined
            && (detail.bookId !== bookId || detail.code !== code)) return
          reread()
        }
        const key = chapterEnhanceKey(bookId, code)
        const onStorage = event => {
          if (event !== null && event !== undefined && event.key !== null && event.key !== key) return
          reread()
        }
        window.addEventListener(ENHANCE_EVENT, onEvent)
        window.addEventListener('storage', onStorage)
        return () => {
          window.removeEventListener(ENHANCE_EVENT, onEvent)
          window.removeEventListener('storage', onStorage)
        }
      }, [bookId, code])
      const setEnhance = useCallback(next => {
        const written = writeChapterEnhance(bookId, code, next)
        setValue(written)
        return written
      }, [bookId, code])
      return [value, setEnhance]
    }

    /**
     * The SVG filters behind the enhancement levels. Both paper surfaces render
     * one copy; the CSS references them by id. The inverted family first
     * inverts and hue-rotates exactly like the plain paper switch, then levels
     * only the pixels whose chroma is low, so coloured illustrations survive
     * untouched. The day family does the same levelling around a pivot, plus a
     * sub-pixel erosion that thickens dark strokes, and never inverts.
     * @returns {import('react').ReactElement} the hidden filter definitions.
     */
    function EnhanceDefs() {
      const transfer = (name, curve) => h(name, { type: 'linear', slope: curve.slope, intercept: curve.intercept })
      // The chroma mask: |orig - gray| is near zero for paper and ink and large
      // for a coloured illustration, so levelled pixels only replace grey ones.
      const chromaMask = (orig, gray) => [
        h('feBlend', { key: 'chroma-diff', in: orig, in2: gray, mode: 'difference', result: 'chromaDiff' }),
        h('feColorMatrix', {
          key: 'chroma', in: 'chromaDiff', type: 'matrix', result: 'chroma',
          values: '0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  3 3 3 0 -0.10',
        }),
        h('feComposite', { key: 'only-gray', in: 'levelled', in2: 'chroma', operator: 'out', result: 'onlyGray' }),
        h('feComposite', { key: 'over', in: 'onlyGray', in2: orig, operator: 'over' }),
      ]
      return h('svg', { className: 'md-enh-defs', width: 0, height: 0, 'aria-hidden': true, focusable: 'false' },
        Object.keys(ENHANCE_CURVES).map(level => {
          const curve = enhanceTransfer(level)
          return h('filter', {
            key: level,
            id: `pdfdesk-enh-${level}`,
            'color-interpolation-filters': 'sRGB',
            x: '0%', y: '0%', width: '100%', height: '100%',
          },
            // Same inversion the plain switch uses: invert the channels, then
            // rotate the hue back so colours come out the right way round.
            h('feColorMatrix', { key: 'inv', in: 'SourceGraphic', type: 'matrix', result: 'inv', values: '-1 0 0 0 1  0 -1 0 0 1  0 0 -1 0 1  0 0 0 1 0' }),
            h('feColorMatrix', { key: 'base', in: 'inv', type: 'hueRotate', values: '180', result: 'base' }),
            h('feColorMatrix', { key: 'gray', in: 'base', type: 'saturate', values: '0', result: 'gray' }),
            h('feComponentTransfer', { key: 'level', in: 'gray', result: 'levelled' },
              transfer('feFuncR', curve), transfer('feFuncG', curve), transfer('feFuncB', curve)),
            ...chromaMask('base', 'gray')
          )
        }),
        Object.keys(DAY_CURVES).map(level => {
          const curve = dayTransfer(level)
          return h('filter', {
            key: `day-${level}`,
            id: `pdfdesk-day-${level}`,
            'color-interpolation-filters': 'sRGB',
            x: '0%', y: '0%', width: '100%', height: '100%',
          },
            h('feColorMatrix', { key: 'gray', in: 'SourceGraphic', type: 'saturate', values: '0', result: 'gray' }),
            // No morphology: eroding the glyphs (even at 0.12 px) ate the
            // antialiased edge pixels, which read as "a few pixels missing"
            // from the type. A gentle contrast curve alone keeps the shapes.
            h('feComponentTransfer', { key: 'level', in: 'gray', result: 'levelled' },
              transfer('feFuncR', curve), transfer('feFuncG', curve), transfer('feFuncB', curve)),
            ...chromaMask('SourceGraphic', 'gray')
          )
        })
      )
    }

export {
  EnhanceDefs,
  normalizeEnhance,
  enhActive,
  enhanceTransfer,
  dayTransfer,
  useChapterEnhance,
  readChapterEnhance,
  writeChapterEnhance,
  chapterEnhanceKey,
  ENHANCE_CURVES,
  ENHANCE_BLACK,
  ENHANCE_LEVELS,
  DAY_CURVES,
}
