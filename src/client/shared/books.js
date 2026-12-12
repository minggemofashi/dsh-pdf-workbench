/**
 * Book-level facts that do not need the catalog around them.
 * @module dsh-pdf-workbench/client/shared/books
 */

    /**
     * Pages covered by a book's chapter ranges, or 0 when a range is missing.
     * The plate shows a page count only when every chapter carries one, so the
     * number is the book's own metadata rather than a guess.
     * @param {{ chapters?: Array<{ pages?: unknown }> }} book - the book row.
     * @returns {number} total pages, or 0 when unknown.
     */
    function bookPageTotal(book) {
      const chapters = Array.isArray(book.chapters) ? book.chapters : []
      if (chapters.length === 0) return 0
      let total = 0
      for (const chapter of chapters) {
        const match = /(\d+)\s*[-–—~]\s*(\d+)/.exec(String(chapter.pages ?? ''))
        if (match === null) return 0
        const from = Number(match[1])
        const to = Number(match[2])
        if (!Number.isFinite(from) || !Number.isFinite(to)) return 0
        total += Math.abs(to - from) + 1
      }
      return total
    }

export {
  bookPageTotal,
}
