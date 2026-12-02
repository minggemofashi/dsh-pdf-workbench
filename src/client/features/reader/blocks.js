/**
 * Parsing a page's text blocks for the workbench inspector: the lines, their
 * bounding boxes and the order the catalog lists them in.
 * @module dsh-pdf-workbench/client/features/reader/blocks
 */

import { h } from '../../shared/react.js'

    /**
     * Split one PDF page into text blocks with normalized boxes (0..1).
     * M1 debug helper: lines are merged into paragraphs by vertical gap;
     * a block whose line height clearly exceeds the median is a heading.
     * @param {object} page - a pdf.js page.
     * @returns {Promise<object[]>} blocks with id/page/kind/bbox/text.
     */
    async function parsePageBlocks(page) {
      const viewport = page.getViewport({ scale: 1 })
      const width = viewport.width
      const height = viewport.height
      const content = await page.getTextContent()
      const items = []
      for (const item of content.items) {
        if (typeof item.str !== 'string' || item.str.trim() === '') continue
        const transform = item.transform
        const fontHeight = Math.hypot(transform[2], transform[3]) || Math.abs(transform[3]) || 1
        const start = viewport.convertToViewportPoint(transform[4], transform[5])
        const finish = viewport.convertToViewportPoint(transform[4] + (item.width || 0), transform[5])
        items.push({
          text: item.str,
          x: Math.min(start[0], finish[0]),
          right: Math.max(start[0], finish[0]),
          baseline: start[1],
          h: fontHeight,
        })
      }
      if (items.length === 0) return []
      const sizes = items.map(item => item.h).sort((a, b) => a - b)
      const median = sizes[Math.floor(sizes.length / 2)] || 1
      const lines = []
      for (const item of items) {
        const line = lines.find(candidate => Math.abs(candidate.baseline - item.baseline) <= Math.max(2, item.h * 0.5))
        if (line === undefined) {
          lines.push({ baseline: item.baseline, items: [item] })
        } else {
          line.items.push(item)
          line.baseline = Math.min(line.baseline, item.baseline)
        }
      }
      for (const line of lines) {
        line.items.sort((a, b) => a.x - b.x)
        line.text = line.items.map(item => item.text).join('').replace(/\s+/g, ' ').trim()
        line.left = Math.min(...line.items.map(item => item.x))
        line.right = Math.max(...line.items.map(item => item.right))
        line.h = Math.max(...line.items.map(item => item.h))
        line.top = line.baseline - line.h
      }
      lines.sort((a, b) => a.top - b.top)
      const leftCounts = new Map()
      const rightCounts = new Map()
      for (const line of lines) {
        const left = Math.round(line.left)
        const right = Math.round(line.right)
        leftCounts.set(left, (leftCounts.get(left) ?? 0) + 1)
        rightCounts.set(right, (rightCounts.get(right) ?? 0) + 1)
      }
      const mode = counts => [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 0
      const bodyLeft = mode(leftCounts)
      const bodyRight = mode(rightCounts)
      const contentWidth = Math.max(1, bodyRight - bodyLeft)
      for (const line of lines) {
        const width = line.right - line.left
        line.formula = width < contentWidth * 0.95
          && (line.left - bodyLeft > line.h * 1.5 || bodyRight - line.right > line.h * 1.5)
      }
            const blocks = []
      let current = null
      for (const line of lines) {
        if (line.text === '') continue
        if (current !== null) {
          const gap = line.top - current.bottom
          const indented = line.left > current.lastLeft + Math.max(3, line.h * 0.8)
          if (line.formula === current.formula && !indented && gap <= Math.max(current.h * 0.9, line.h * 1.2) && line.left <= current.right + line.h * 1.5) {
            current.lines.push(line)
            current.bottom = Math.max(current.bottom, line.baseline)
            current.left = Math.min(current.left, line.left)
            current.right = Math.max(current.right, line.right)
            current.h = Math.max(current.h, line.h)
            current.lastLeft = line.left
            continue
          }
        }
        current = {
          lines: [line],
          top: line.top,
          bottom: line.baseline,
          left: line.left,
          right: line.right,
          h: line.h,
          lastLeft: line.left,
          formula: line.formula === true,
        }
        blocks.push(current)
      }
      return blocks.map((block, index) => {
        // Text items under-report ink: headings and the left edge need a
        // margin proportional to the line height, not a fixed 3pt.
        const pad = Math.max(2, Math.min(6, block.h * 0.3))
        return {
          id: `b-${String(page.pageNumber).padStart(4, '0')}-${String(index + 1).padStart(2, '0')}`,
          page: page.pageNumber,
          kind: block.formula === true ? 'formula' : (block.h > median * 1.25 && (block.right - block.left) < contentWidth * 0.62 ? 'heading' : 'paragraph'),
          bbox: [
            Math.max(0, (block.left - pad) / width),
            Math.max(0, (block.top - pad) / height),
            Math.min(width, block.right - block.left + pad * 2) / width,
            Math.min(height, block.bottom - block.top + pad * 2) / height,
          ],
          text: block.lines.map(line => line.text).join(' ').slice(0, 400),
        }
      })
    }

export {
  parsePageBlocks,
}
