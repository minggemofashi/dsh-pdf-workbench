/**
 * Blank-sheet export: turn the stored marks into a standalone SVG and then a
 * PNG, without a server or a second renderer dependency.
 *
 * The geometry is the same page-fraction data the editor draws. rough.js wobble
 * is not reproduced in the export (clean shapes), and pressure-thinned stroke
 * segments use their saved width: the export is a faithful layout, not a pixel
 * copy of the editor's rough line.
 *
 * @module dsh-pdf-workbench/client/features/blanks/export
 */

import { noteBox } from '../../shared/geometry.js'
import { NOTE_FONTS, paperInkColor } from '../ink/marks.js'
import { sheetFileText } from './sheet-file.js'

    /** The XML-safe text of one attribute or text node. */
    const ESCAPES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' }

    /**
     * @param {unknown} value - raw text.
     * @returns {string} XML-safe text.
     */
    function esc(value) {
      return String(value ?? '').replace(/[&<>\u0022\u0027]/gu, character => ESCAPES[character])
    }

    /**
     * @param {unknown} value - number-like value.
     * @param {number} [fallback] - value when unreadable.
     * @returns {number} a finite number.
     */
    function num(value, fallback = 0) {
      const number = Number(value)
      return Number.isFinite(number) ? number : fallback
    }

    /**
     * One page fraction as an export pixel, rounded to 0.01px so the SVG stays
     * readable instead of carrying floating-point tails.
     * @param {unknown} value - page fraction.
     * @param {number} size - export width or height.
     * @returns {number} the pixel coordinate.
     */
    function sheetPx(value, size) {
      return Math.round(num(value) * size * 100) / 100
    }

    /**
     * The `<g>` attributes that rotate one shape around its box/page centre.
     * @param {object} entry - the shape.
     * @param {number} width - export width in pixels.
     * @param {number} height - export height in pixels.
     * @returns {string} an attribute string, or ''.
     */
    function rotationAttr(entry, width, height) {
      const angle = num(entry.angle)
      if (angle === 0) return ''
      const line = entry.shape === 'line' || entry.shape === 'arrow'
      const cx = line ? (sheetPx(entry.x0, width) + sheetPx(entry.x1, width)) / 2 : sheetPx(entry.x, width) + sheetPx(entry.w, width) / 2
      const cy = line ? (sheetPx(entry.y0, height) + sheetPx(entry.y1, height)) / 2 : sheetPx(entry.y, height) + sheetPx(entry.h, height) / 2
      return ` transform="rotate(${Math.round((angle * 180) / Math.PI * 100) / 100} ${cx} ${cy})"`
    }

    /**
     * @param {object} entry - a shape.
     * @param {number} width - export width.
     * @param {number} height - export height.
     * @returns {string} the shape SVG.
     */
    function shapeSvg(entry, width, height) {
      // The export is white paper in every theme: a mono ink stored as white
      // (chosen on an inverted sheet) must darken here like it does on white
      // screen paper, while a coloured ink and a literal fill stay themselves.
      const stroke = esc(paperInkColor(entry.color ?? '#1f1f1f', false))
      const sw = num(entry.width, 2)
      const opacity = num(entry.opacity, 1)
      const fill = typeof entry.fill === 'string' && entry.fill !== '' ? esc(entry.fill) : 'none'
      const dash = entry.strokeStyle === 'dashed' ? ' stroke-dasharray="7 5"' : entry.strokeStyle === 'dotted' ? ' stroke-dasharray="2 4"' : ''
      const common = `fill="${fill}" stroke="${stroke}" stroke-width="${sw}" opacity="${opacity}" stroke-linecap="round" stroke-linejoin="round"${dash}`
      const rotate = rotationAttr(entry, width, height)
      if (entry.shape === 'line' || entry.shape === 'arrow') {
        const x0 = sheetPx(entry.x0, width)
        const y0 = sheetPx(entry.y0, height)
        const x1 = sheetPx(entry.x1, width)
        const y1 = sheetPx(entry.y1, height)
        let body = `<line x1="${x0}" y1="${y0}" x2="${x1}" y2="${y1}" ${common}/>`
        if (entry.shape === 'arrow') {
          const angle = Math.atan2(y1 - y0, x1 - x0)
          const length = Math.max(10, sw * 4)
          for (const side of [-0.5, 0.5]) {
            body += `<line x1="${x1}" y1="${y1}" x2="${x1 - length * Math.cos(angle + side)}" y2="${y1 - length * Math.sin(angle + side)}" ${common}/>`
          }
        }
        return rotate === '' ? body : `<g${rotate}>${body}</g>`
      }
      const x = sheetPx(entry.x, width)
      const y = sheetPx(entry.y, height)
      const boxW = sheetPx(entry.w, width)
      const boxH = sheetPx(entry.h, height)
      let body = ''
      if (entry.shape === 'rect') body = `<rect x="${x}" y="${y}" width="${boxW}" height="${boxH}" ${common}/>`
      else if (entry.shape === 'ellipse') body = `<ellipse cx="${x + boxW / 2}" cy="${y + boxH / 2}" rx="${Math.abs(boxW) / 2}" ry="${Math.abs(boxH) / 2}" ${common}/>`
      else if (entry.shape === 'diamond') {
        body = `<polygon points="${x + boxW / 2},${y} ${x + boxW},${y + boxH / 2} ${x + boxW / 2},${y + boxH} ${x},${y + boxH / 2}" ${common}/>`
      }
      return rotate === '' ? body : `<g${rotate}>${body}</g>`
    }

    /**
     * @param {object} entry - a text note.
     * @param {number} width - export width.
     * @param {number} height - export height.
     * @returns {string} the text SVG.
     */
    function textSvg(entry, width, height) {
      const x = sheetPx(entry.x, width)
      const y = sheetPx(entry.y, height)
      const size = num(entry.fontSize, 14)
      const align = entry.textAlign === 'center' ? 'middle' : entry.textAlign === 'right' ? 'end' : 'start'
      const anchorX = align === 'middle' ? x + sheetPx(entry.w, width) / 2 : align === 'end' ? x + sheetPx(entry.w, width) : x
      const family = NOTE_FONTS[entry.fontFamily] ?? NOTE_FONTS.normal
      const weight = entry.fontWeight === 'bold' ? 'bold' : 'normal'
      const style = entry.fontStyle === 'italic' ? 'italic' : 'normal'
      const color = esc(paperInkColor(entry.color ?? '#1f1f1f', false))
      const lines = String(entry.text ?? '').split('\n')
      const tspans = lines.map((line, index) => `<tspan x="${anchorX}" dy="${index === 0 ? 0 : size * 1.35}">${esc(line)}</tspan>`).join('')
      return `<text x="${anchorX}" y="${y + size * 0.85}" font-size="${size}" font-family="${esc(family)}" font-weight="${weight}" font-style="${style}" text-anchor="${align}" fill="${color}" opacity="${num(entry.opacity, 1)}">${tspans}</text>`
    }

    /** Padding around the content box, in A4 canvas pixels. */
    const EXPORT_PAD = 24

    /**
     * The stored marks' bounding box, in A4 fractions. Null when nothing is drawn.
     * Kept in step with the editor's fit-to-content box (the card thumbnail and
     * "fit content" button use the same notion of where the ink is).
     * @param {object[]} elements - the sheet's marks.
     * @returns {{ x: number, y: number, w: number, h: number } | null} the box.
     */
    function blankBounds(elements) {
      /** @type {{ x: number, y: number, w: number, h: number } | null} */
      let box = null
      for (const entry of Array.isArray(elements) ? elements : []) {
        if (entry === null || typeof entry !== 'object') continue
        let rect = null
        if (entry.kind === 'image') {
          if (!Number.isFinite(entry.x) || !Number.isFinite(entry.y)) continue
          rect = { x: entry.x, y: entry.y, w: Math.max(0.001, Number(entry.w) || 0.001), h: Math.max(0.001, Number(entry.h) || 0.001) }
        } else if (entry.kind === 'text') rect = noteBox(entry)
        else if (entry.kind === 'shape') {
          const xs = [entry.x, entry.x0].filter(value => Number.isFinite(value))
          const ys = [entry.y, entry.y0].filter(value => Number.isFinite(value))
          const w = Number.isFinite(entry.w) ? entry.w : Math.abs((entry.x1 ?? entry.x) - entry.x)
          const h = Number.isFinite(entry.h) ? entry.h : Math.abs((entry.y1 ?? entry.y) - entry.y)
          rect = { x: Math.min(...xs), y: Math.min(...ys), w: Math.max(0.001, w), h: Math.max(0.001, h) }
        } else if (Array.isArray(entry.points) && entry.points.length > 0) {
          let minX = Infinity
          let minY = Infinity
          let maxX = -Infinity
          let maxY = -Infinity
          for (const point of entry.points) {
            if (!Array.isArray(point) || point.length < 2) continue
            minX = Math.min(minX, point[0])
            minY = Math.min(minY, point[1])
            maxX = Math.max(maxX, point[0])
            maxY = Math.max(maxY, point[1])
          }
          if (Number.isFinite(minX)) rect = { x: minX, y: minY, w: Math.max(0.001, maxX - minX), h: Math.max(0.001, maxY - minY) }
        }
        if (rect === null) continue
        box = box === null
          ? { x: rect.x, y: rect.y, w: rect.w, h: rect.h }
          : {
            x: Math.min(box.x, rect.x),
            y: Math.min(box.y, rect.y),
            w: Math.max(box.x + box.w, rect.x + rect.w) - Math.min(box.x, rect.x),
            h: Math.max(box.y + box.h, rect.y + rect.h) - Math.min(box.y, rect.y),
          }
      }
      return box
    }

    /**
     * The export frame: the ink's box plus padding, in canvas pixels. An empty
     * sheet falls back to the whole A4 (the paper shadow the editor shows).
     * @param {object} blank - the sheet (only `size` is used).
     * @param {object[]} elements - the sheet's marks.
     * @returns {{ x: number, y: number, w: number, h: number, width: number, height: number }} the frame and the page size.
     */
    function blankExportBox(blank, elements) {
      const width = Math.max(1, num(blank?.size?.width, 794))
      const height = Math.max(1, num(blank?.size?.height, 1123))
      const box = blankBounds(elements)
      if (box === null) return { x: 0, y: 0, w: width, h: height, width, height }
      const x0 = box.x * width - EXPORT_PAD
      const y0 = box.y * height - EXPORT_PAD
      const x1 = (box.x + box.w) * width + EXPORT_PAD
      const y1 = (box.y + box.h) * height + EXPORT_PAD
      return {
        x: Math.round(x0 * 100) / 100,
        y: Math.round(y0 * 100) / 100,
        w: Math.max(1, Math.round((x1 - x0) * 100) / 100),
        h: Math.max(1, Math.round((y1 - y0) * 100) / 100),
        width,
        height,
      }
    }

    /**
     * One pasted image as an SVG `<image>`. The editor draws images under the
     * ink; the export keeps that order (see {@link blankSvg}).
     * @param {object} entry - the image element.
     * @param {number} width - export width in pixels.
     * @param {number} height - export height in pixels.
     * @returns {string} the image SVG.
     */
    function imageSvg(entry, width, height) {
      const src = esc(entry.src)
      const opacity = num(entry.opacity, 1)
      return `<image x="${sheetPx(entry.x, width)}" y="${sheetPx(entry.y, height)}" width="${sheetPx(entry.w, width)}" height="${sheetPx(entry.h, height)}" preserveAspectRatio="none" opacity="${opacity}" href="${src}" xlink:href="${src}"/>`
    }

    /**
     * Build one standalone SVG for a blank sheet, cropped to its content.
     * @param {object} blank - the sheet (only `size` is used).
     * @param {object[]} elements - the sheet's marks.
     * @returns {string} the SVG document.
     */
    function blankSvg(blank, elements) {
      const page = blankExportBox(blank, elements)
      const frame = { x: page.x, y: page.y, w: page.w, h: page.h }
      const marks = Array.isArray(elements) ? elements : []
      // Images are the background layer, exactly as the editor stacks them
      // under the ink.
      const ordered = marks.filter(entry => entry !== null && typeof entry === 'object' && entry.kind === 'image')
        .concat(marks.filter(entry => !(entry !== null && typeof entry === 'object' && entry.kind === 'image')))
      const body = ordered.map(entry => {
        if (entry === null || typeof entry !== 'object') return ''
        if (entry.kind === 'image') return imageSvg(entry, page.width, page.height)
        if (entry.kind === 'text') return textSvg(entry, page.width, page.height)
        if (entry.kind === 'shape') return shapeSvg(entry, page.width, page.height)
        const points = Array.isArray(entry.points) ? entry.points : []
        if (points.length < 2) return ''
        const stroke = esc(paperInkColor(entry.color ?? '#1f1f1f', false))
        const sw = num(entry.width, 2)
        const opacity = num(entry.opacity, 1)
        const polyline = points.map(point => `${sheetPx(point[0], page.width)},${sheetPx(point[1], page.height)}`).join(' ')
        return `<polyline points="${polyline}" fill="none" stroke="${stroke}" stroke-width="${sw}" opacity="${opacity}" stroke-linecap="round" stroke-linejoin="round"/>`
      }).join('')
      return `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${frame.w}" height="${frame.h}" viewBox="${frame.x} ${frame.y} ${frame.w} ${frame.h}"><rect x="${frame.x}" y="${frame.y}" width="${frame.w}" height="${frame.h}" fill="#ffffff"/>${body}</svg>`
    }

    /**
     * The card thumbnail: the same cropped SVG as the export, as a data URI.
     * @param {object[]} elements - the sheet's marks.
     * @param {{ width: number, height: number }} [size] - the A4 reference.
     * @returns {string} a data URI, or '' when there is nothing to draw.
     */
    function blankThumb(elements, size) {
      if (!Array.isArray(elements) || elements.length === 0) return ''
      const unit = size !== null && size !== undefined && Number.isFinite(size.width) && Number.isFinite(size.height)
        ? size
        : { width: 794, height: 1123 }
      return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(blankSvg({ size: unit }, elements))}`
    }

    /**
     * Rasterize one blank sheet to a PNG and start a download.
     * @param {object} blank - the sheet.
     * @param {object[]} elements - its marks.
     * @param {string} [name] - download stem.
     * @returns {Promise<void>} completion after the click.
     */
    async function exportBlankPng(blank, elements, name) {
      if (typeof document === 'undefined' || typeof Image !== 'function') throw new Error('export unavailable')
      const box = blankExportBox(blank, elements)
      const svg = blankSvg(blank, elements)
      const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml;charset=utf-8' }))
      try {
        const image = new Image()
        await /** @type {Promise<void>} */ (new Promise((resolve, reject) => {
          image.onload = () => resolve()
          image.onerror = () => reject(new Error('svg image failed'))
          image.src = url
        }))
        const scale = 2
        const canvas = document.createElement('canvas')
        canvas.width = Math.round(box.w * scale)
        canvas.height = Math.round(box.h * scale)
        const context = canvas.getContext('2d')
        if (context === null) throw new Error('canvas unavailable')
        context.fillStyle = '#ffffff'
        context.fillRect(0, 0, canvas.width, canvas.height)
        context.drawImage(image, 0, 0, canvas.width, canvas.height)
        const png = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'))
        if (png === null) throw new Error('png encoding failed')
        const link = document.createElement('a')
        const safe = String(name ?? blank?.title ?? 'blank').replace(/[\\/:*?"<>|]+/gu, '-').slice(0, 60) || 'blank'
        link.href = URL.createObjectURL(png)
        link.download = `${safe}.png`
        link.click()
        window.setTimeout(() => URL.revokeObjectURL(link.href), 2000)
      } finally {
        URL.revokeObjectURL(url)
      }
    }

    /**
     * Download one sheet as a JSON file another sheet can import. The file is
     * self-contained: pasted images travel inside it as data URLs.
     * @param {object} blank - the sheet (`title` becomes the file name).
     * @param {object[]} elements - its marks.
     * @returns {void}
     */
    function exportSheetJson(blank, elements) {
      if (typeof document === 'undefined' || typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function') {
        throw new Error('export unavailable')
      }
      const blob = new Blob([sheetFileText(blank, elements)], { type: 'application/json' })
      const link = document.createElement('a')
      const safe = String(blank?.title ?? '').replace(/[\\/:*?\u0022<>|]+/gu, '-').slice(0, 60) || 'blank'
      link.href = URL.createObjectURL(blob)
      link.download = `${safe}.白纸.json`
      link.click()
      window.setTimeout(() => URL.revokeObjectURL(link.href), 2000)
    }

export {
  blankBounds,
  blankExportBox,
  blankSvg,
  blankThumb,
  exportBlankPng,
  exportSheetJson,
}
