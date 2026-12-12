/**
 * The pure geometry behind annotation and ink: page coordinates, the shared
 * plane's margins and clamping, stroke hit testing, and the note box.
 *
 * Nothing here touches React, the network or storage: every function takes what
 * it needs and returns a value, which is exactly what makes the annotation code
 * testable outside the browser. Feature modules (the reader, the preview, the
 * ink layer) import these instead of keeping their own copy.
 * @module dsh-pdf-workbench/client/shared/geometry
 */

    /**
     * A light moving average for freehand strokes: dense pointer samples stay
     * readable instead of looking like a staircase, while the first and last
     * points (where the stroke starts and ends) do not move.
     * @param {Array<[number, number, number?]>} points - sampled points.
     * @returns {Array<[number, number, number?]>} the smoothed points.
     */
    function smoothStroke(points) {
      if (!Array.isArray(points) || points.length < 3) return points
      const out = [points[0]]
      for (let index = 1; index < points.length - 1; index += 1) {
        const previous = points[index - 1]
        const current = points[index]
        const next = points[index + 1]
        out.push([
          (previous[0] + current[0] * 2 + next[0]) / 4,
          (previous[1] + current[1] * 2 + next[1]) / 4,
          ((previous[2] ?? 0.5) + (current[2] ?? 0.5) * 2 + (next[2] ?? 0.5)) / 4,
        ])
      }
      out.push(points[points.length - 1])
      return out
    }

    /**
     * The page-fraction box of a text note. Notes saved before boxes existed
     * only carry x/y, so they get a stable size derived from their text; the
     * first resize writes explicit w/h without touching the text or style.
     * @param {object} entry - a stored text note.
     * @returns {{ x: number, y: number, w: number, h: number }} the box.
     */
    function noteBox(entry) {
      const text = String(entry.text ?? '')
      const fallbackWidth = Math.min(0.7, Math.max(0.18, text.length * 0.018))
      const w = Number.isFinite(entry.w) && entry.w > 0 ? entry.w : fallbackWidth
      const h = Number.isFinite(entry.h) && entry.h > 0 ? entry.h : 0.09
      return { x: entry.x, y: entry.y, w, h }
    }

    /**
     * A shape's stored rotation, in radians. Missing or non-finite values read
     * as 0 so every old mark keeps its exact geometry.
     * @param {object} entry - a stored mark.
     * @returns {number} the angle in radians.
     */
    function shapeAngle(entry) {
      const angle = Number(entry?.angle)
      return Number.isFinite(angle) ? angle : 0
    }

    /**
     * The centre a shape rotates around: its box centre, or a line's midpoint.
     * @param {object} entry - a stored shape.
     * @returns {{ x: number, y: number }} the centre in page units.
     */
    function shapeCenter(entry) {
      if (entry !== null && typeof entry === 'object'
        && (entry.shape === 'line' || entry.shape === 'arrow')) {
        return { x: (Number(entry.x0) + Number(entry.x1)) / 2, y: (Number(entry.y0) + Number(entry.y1)) / 2 }
      }
      return {
        x: (Number(entry?.x) || 0) + (Number(entry?.w) || 0) / 2,
        y: (Number(entry?.y) || 0) + (Number(entry?.h) || 0) / 2,
      }
    }

    /**
     * Rotate one point around a centre.
     * @param {[number, number]} point - the point.
     * @param {{ x: number, y: number }} center - the pivot.
     * @param {number} angle - radians, positive clockwise in screen coordinates.
     * @returns {[number, number]} the rotated point.
     */
    function rotatePoint(point, center, angle) {
      const cos = Math.cos(angle)
      const sin = Math.sin(angle)
      const dx = point[0] - center.x
      const dy = point[1] - center.y
      return [center.x + dx * cos - dy * sin, center.y + dx * sin + dy * cos]
    }

    /**
     * Rotate one delta vector.
     * @param {[number, number]} vector - the delta.
     * @param {number} angle - radians.
     * @returns {[number, number]} the rotated delta.
     */
    function rotateVector(vector, angle) {
      const cos = Math.cos(angle)
      const sin = Math.sin(angle)
      return [vector[0] * cos - vector[1] * sin, vector[0] * sin + vector[1] * cos]
    }

    /**
     * The page aspect (height / width) a shape was drawn on.
     * @param {object} entry - the stored shape.
     * @returns {number} the ratio; A4 portrait when the shape predates it.
     */
    function shapeRatio(entry) {
      const ratio = Number(entry?.ratio)
      return Number.isFinite(ratio) && ratio > 0 ? ratio : 1.4142
    }

    /**
     * Move a point from the shape's own axes into display space, i.e. apply
     * S · R(angle) · S^-1 with S = diag(W, H). The mark layer is a stretched
     * unit square, so this is the transform that renders as a rigid rotation.
     * @param {object} entry - the stored shape (angle, ratio).
     * @param {[number, number]} point - point in the shape's axes.
     * @returns {[number, number]} the same point in display space.
     */
    function shapeToDisplay(entry, point) {
      const angle = shapeAngle(entry)
      if (angle === 0) return point
      const ratio = shapeRatio(entry)
      const centre = shapeCenter(entry)
      const cos = Math.cos(angle)
      const sin = Math.sin(angle)
      const dx = point[0] - centre.x
      const dy = point[1] - centre.y
      return [centre.x + cos * dx - sin * ratio * dy, centre.y + (sin / ratio) * dx + cos * dy]
    }

    /**
     * The inverse of {@link shapeToDisplay}: display point → shape axes. Used by
     * hit testing so a rotated shape is tested where it really sits.
     * @param {object} entry - the stored shape.
     * @param {[number, number]} point - point in display space.
     * @returns {[number, number]} the point in the shape's axes.
     */
    function shapeFromDisplay(entry, point) {
      const angle = shapeAngle(entry)
      if (angle === 0) return point
      const ratio = shapeRatio(entry)
      const centre = shapeCenter(entry)
      const cos = Math.cos(angle)
      const sin = Math.sin(angle)
      const dx = point[0] - centre.x
      const dy = point[1] - centre.y
      return [centre.x + cos * dx + sin * ratio * dy, centre.y - (sin / ratio) * dx + cos * dy]
    }

    /**
     * Wrap an angle into (-π, π] so a stored drag does not grow without bound.
     * @param {number} value - radians.
     * @returns {number} the wrapped angle.
     */
    function normalizeAngle(value) {
      let angle = Number.isFinite(Number(value)) ? Number(value) : 0
      angle %= Math.PI * 2
      if (angle > Math.PI) angle -= Math.PI * 2
      if (angle < -Math.PI) angle += Math.PI * 2
      return angle
    }

    /**
     * Where a pointer event lands on a page-sized layer, in page coordinates
     * (0..1). Every annotation layer is exactly the page box, so the same
     * numbers work at any zoom and in any column.
     * @param {{ clientX: number, clientY: number }} event - the pointer event.
     * @param {Element | null} node - the page-sized element.
     * @returns {[number, number] | null} the point, or null when the box has no area.
     */
    function inkPointOf(event, node) {
      if (node === null || node === undefined || typeof node.getBoundingClientRect !== 'function') return null
      const rect = node.getBoundingClientRect()
      if (rect.width === 0 || rect.height === 0) return null
      return [
        Math.min(1, Math.max(0, (event.clientX - rect.left) / rect.width)),
        Math.min(1, Math.max(0, (event.clientY - rect.top) / rect.height)),
      ]
    }

    /**
     * Where a pointer lands in page coordinates **without** clamping to the
     * page: the shared plane lets a mark live outside the page, so a point
     * there has to keep its sign and distance.
     * @param {{ clientX: number, clientY: number }} event - the pointer event.
     * @param {Element | null} node - the page-sized element.
     * @returns {[number, number] | null} the point, or null when the box has no area.
     */
    function inkPointOfFree(event, node) {
      if (node === null || node === undefined || typeof node.getBoundingClientRect !== 'function') return null
      const rect = node.getBoundingClientRect()
      if (rect.width === 0 || rect.height === 0) return null
      return [
        (event.clientX - rect.left) / rect.width,
        (event.clientY - rect.top) / rect.height,
      ]
    }

    /**
     * How far a mark may sit outside its page, in page units. These are the
     * defaults: five page widths to each side and one page height above and
     * below. The toolbar can add a page at a time; the value is remembered.
     */
    const PLANE_MARGINS = { left: 5, right: 5, top: 1, bottom: 1 }

    /**
     * Keep a free pointer point inside the shared plane's margin.
     * @param {[number, number]} point - unclamped page coordinates.
     * @param {{ left: number, right: number, top: number, bottom: number }} [margins] - the plane.
     * @returns {[number, number]} the point inside the plane.
     */
    function clampInkPoint(point, margins) {
      const plane = margins === undefined || margins === null ? PLANE_MARGINS : margins
      const clamp = (value, min, max) => Math.min(max, Math.max(min, value))
      return [
        clamp(point[0], -plane.left, 1 + plane.right),
        clamp(point[1], -plane.top, 1 + plane.bottom),
      ]
    }

    /**
     * Whether one mark lies inside its page. Off-page marks belong to the shared
     * plane; the page views hide them so they cannot bleed over the toolbar.
     * @param {object} entry - a stored annotation.
     * @returns {boolean} true when every anchor is on the page.
     */
    /**
     * How far a hit test reaches at one box width: ~8px of slack plus half the
     * stroke's own width, in page units.
     * @param {number} widthPx - the stroke's width in pixels.
     * @param {number} boxWidth - the page box's width in pixels.
     * @returns {number} the reach in page units.
     */
    function inkReach(widthPx, boxWidth) {
      return (8 + widthPx / 2) / Math.max(1, boxWidth)
    }

    /**
     * Whether a point touches one stroke: the nearest point on any segment.
     * @param {object} stroke - a stored stroke.
     * @param {[number, number]} point - the pointer in page coordinates.
     * @param {number} reach - the tolerance in page units.
     * @returns {boolean} true when the point is within reach of the line.
     */
    function inkStrokeHits(stroke, point, reach) {
      const points = Array.isArray(stroke.points) ? stroke.points : []
      for (let index = 1; index < points.length; index += 1) {
        const [x1, y1] = points[index - 1]
        const [x2, y2] = points[index]
        const dx = x2 - x1
        const dy = y2 - y1
        const length = dx * dx + dy * dy
        const t = length === 0 ? 0 : Math.max(0, Math.min(1, ((point[0] - x1) * dx + (point[1] - y1) * dy) / length))
        const dist = Math.hypot(point[0] - (x1 + t * dx), point[1] - (y1 + t * dy))
        if (dist < reach) return true
      }
      return false
    }

    /**
     * Whether a point touches one mark: a text note's rough box, or a stroke.
     * The reach comes in as a function of stroke width, so each column keeps its
     * own eraser size while the math stays in one place.
     * @param {object} entry - a stored mark (text or stroke).
     * @param {[number, number]} point - the pointer in page coordinates.
     * @param {(widthPx: number) => number} reachForWidth - pixel width to page units.
     * @returns {boolean} true when the point hits the mark.
     */
    function inkHit(entry, point, reachForWidth) {
      if (entry.kind === 'text') {
        const reach = reachForWidth(2)
        const box = noteBox(entry)
        return point[0] >= box.x - reach && point[0] <= box.x + box.w + reach
          && point[1] >= box.y - reach && point[1] <= box.y + box.h + reach
      }
      if (entry.kind === 'shape') {
        const reach = reachForWidth(Number(entry.width) || 2) + 0.012
        if (entry.shape === 'line' || entry.shape === 'arrow') {
          const x0 = entry.x0
          const y0 = entry.y0
          const x1 = entry.x1
          const y1 = entry.y1
          const dx = x1 - x0
          const dy = y1 - y0
          const length = dx * dx + dy * dy
          const t = length === 0 ? 0 : Math.max(0, Math.min(1, ((point[0] - x0) * dx + (point[1] - y0) * dy) / length))
          return Math.hypot(point[0] - (x0 + t * dx), point[1] - (y0 + t * dy)) <= reach
        }
        // Boxes and ellipses may be rotated; hit in the shape's own axes.
        const local = shapeFromDisplay(entry, point)
        return local[0] >= entry.x - reach && local[0] <= entry.x + entry.w + reach
          && local[1] >= entry.y - reach && local[1] <= entry.y + entry.h + reach
      }
      return inkStrokeHits(entry, point, reachForWidth(Number(entry.width) || 2))
    }


export {
  smoothStroke,
  noteBox,
  shapeAngle,
  shapeCenter,
  shapeRatio,
  shapeToDisplay,
  shapeFromDisplay,
  rotatePoint,
  rotateVector,
  normalizeAngle,
  inkPointOf,
  inkPointOfFree,
  PLANE_MARGINS,
  clampInkPoint,
  inkReach,
  inkStrokeHits,
  inkHit,
}
