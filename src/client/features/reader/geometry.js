/**
 * Reader geometry helpers: how far marks reach off the page, the page-fraction
 * bounds a mark must stay in, and the crop that turns one page into the
 * translated bitmap.
 * @module dsh-pdf-workbench/client/features/reader/geometry
 */

import { noteBox } from '../../shared/geometry.js'
import { h } from '../../shared/react.js'

    /**
     * Keep the wheel scrolling the page when a pointer layer sits above the
     * scroller. The layer is a sibling of the stage (so it can cover the
     * viewport), which means the wheel would not reach the scroller by itself.
     * @param {WheelEvent} event - the wheel event.
     * @returns {void}
     */
    function forwardWheel(event) {
      const host = event.currentTarget === null || event.currentTarget === undefined
        ? null
        : (/** @type {HTMLElement} */ (event.currentTarget)).parentElement
      const scroller = host === null ? null : host.querySelector('.md-reader-stage')
      if (scroller === null || typeof scroller.scrollBy !== 'function') return
      scroller.scrollBy({ top: event.deltaY, left: event.deltaX })
    }

    /**
     * How far marks live above/below the page, in page units. Single mode uses
     * this to unlock vertical panning only where there is actually a note; a
     * page without off-page marks stays perfectly still.
     * @param {object[]} entries - the page's marks.
     * @returns {{ top: number, bottom: number }} positive overhang in page units.
     */
    function offPageExtent(entries) {
      let minY = 0
      let maxY = 0
      const visit = value => {
        const number = Number(value)
        if (!Number.isFinite(number)) return
        if (number < minY) minY = number
        if (number > maxY) maxY = number
      }
      for (const entry of Array.isArray(entries) ? entries : []) {
        if (entry === null || typeof entry !== 'object') continue
        if (entry.kind === 'text') {
          const box = noteBox(entry)
          visit(box.y)
          visit(box.y + box.h)
        } else if (entry.kind === 'shape') {
          if (entry.shape === 'line' || entry.shape === 'arrow') {
            visit(entry.y0)
            visit(entry.y1)
          } else {
            visit(entry.y)
            visit(Number(entry.y) + Number(entry.h))
          }
        } else if (Array.isArray(entry.points)) {
          for (const point of entry.points) visit(point[1])
        }
      }
      return { top: Math.max(0, -minY), bottom: Math.max(0, maxY - 1) }
    }

    /**
     * Axis-aligned page-unit bounds of one mark, used by marquee selection.
     * @param {object} entry - the stored mark.
     * @returns {{ x: number, y: number, w: number, h: number }} the bounds.
     */
    function entryBounds(entry) {
      if (entry === null || typeof entry !== 'object') return { x: 0, y: 0, w: 0, h: 0 }
      if (entry.kind === 'text') return noteBox(entry)
      if (entry.kind === 'shape') {
        if (entry.shape === 'line' || entry.shape === 'arrow') {
          const x = Math.min(Number(entry.x0) || 0, Number(entry.x1) || 0)
          const y = Math.min(Number(entry.y0) || 0, Number(entry.y1) || 0)
          return { x, y, w: Math.abs((Number(entry.x1) || 0) - x), h: Math.abs((Number(entry.y1) || 0) - y) }
        }
        return { x: Number(entry.x) || 0, y: Number(entry.y) || 0, w: Number(entry.w) || 0, h: Number(entry.h) || 0 }
      }
      const points = Array.isArray(entry.points) ? entry.points : []
      let minX = Infinity
      let minY = Infinity
      let maxX = -Infinity
      let maxY = -Infinity
      for (const point of points) {
        const x = Number(point[0])
        const y = Number(point[1])
        if (!Number.isFinite(x) || !Number.isFinite(y)) continue
        if (x < minX) minX = x
        if (y < minY) minY = y
        if (x > maxX) maxX = x
        if (y > maxY) maxY = y
      }
      if (!Number.isFinite(minX)) return { x: 0, y: 0, w: 0, h: 0 }
      return { x: minX, y: minY, w: maxX - minX, h: maxY - minY }
    }

    /**
     * @param {{ x: number, y: number, w: number, h: number }} a - first box.
     * @param {{ x: number, y: number, w: number, h: number }} b - second box.
     * @returns {boolean} whether the boxes overlap.
     */
    function boxesIntersect(a, b) {
      return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h
    }

    /**
     * Paint one overlay/translated page into a JPEG data URL. Both editors use
     * the result as a shared CSS background for every box on that page, which is
     * what keeps a many-box page at one bitmap instead of one canvas per box.
     * @param {object} doc - the overlay or translated pdf.js document.
     * @param {number} pageNumber - 1-based page.
     * @param {number} targetWidth - preferred raster width in pixels.
     * @returns {Promise<{ url: string, hasText: boolean }>} the data URL and whether the page has a text layer.
     */
    async function maskPageImage(doc, pageNumber, targetWidth) {
      try {
        const number = Math.min(pageNumber, doc.numPages || 1)
        const page = await doc.getPage(number)
        const base = page.getViewport({ scale: 1 })
        const width = targetWidth > 0 ? targetWidth : 1200
        const viewport = page.getViewport({ scale: Math.min(2.5, Math.max(1.6, width / base.width)) })
        const canvas = document.createElement('canvas')
        canvas.width = Math.floor(viewport.width)
        canvas.height = Math.floor(viewport.height)
        await page.render({ canvasContext: canvas.getContext('2d'), viewport }).promise
        // A page with no text means the overlay PDF has nothing to reveal there.
        const text = await page.getTextContent()
        const hasText = text.items.some(item => typeof item.str === 'string' && item.str.trim() !== '')
        return { url: canvas.toDataURL('image/jpeg', 0.9), hasText }
      } catch {
        return { url: '', hasText: false }
      }
    }

export {
  offPageExtent,
  entryBounds,
  boxesIntersect,
  maskPageImage,
  forwardWheel,
}
