/**
 * The translated-entry lookup for a mark: an annotation carries the page's
 * translated text so the note overlay can show both languages on one page.
 * @module dsh-pdf-workbench/client/features/ink/translate
 */

    /**
     * Translate one mark, used while dragging a selection.
     * @param {object} entry - the stored mark.
     * @param {number} dx - horizontal page delta.
     * @param {number} dy - vertical page delta.
     * @returns {object} the moved copy.
     */
    function translateEntry(entry, dx, dy) {
      if (entry.kind === 'text') return { ...entry, x: entry.x + dx, y: entry.y + dy }
      if (entry.kind === 'shape') {
        if (entry.shape === 'line' || entry.shape === 'arrow') {
          return { ...entry, x0: entry.x0 + dx, y0: entry.y0 + dy, x1: entry.x1 + dx, y1: entry.y1 + dy }
        }
        return { ...entry, x: entry.x + dx, y: entry.y + dy }
      }
      return { ...entry, points: (entry.points ?? []).map(point => (point.length > 2 ? [point[0] + dx, point[1] + dy, point[2]] : [point[0] + dx, point[1] + dy])) }
    }

export {
  translateEntry,
}
