/**
 * Split-panel page images: the Host thumbnail URLs, the device-pixel paint for
 * a page that scrolls into view, and the two widths the panel uses.
 * @module dsh-pdf-workbench/client/features/split/thumbs
 */

    /**
     * One page thumbnail: paints on demand when it scrolls near the viewport.
     * The bitmap is sized in device pixels (CSS width × device pixel ratio) so a
     * 620px-wide page stays sharp on a HiDPI screen instead of being a 132px
     * bitmap stretched over the cell — the blur the user hit while picking cuts.
     * @param {object} page - pdf.js page.
     * @param {HTMLCanvasElement} canvas - target canvas.
     * @returns {Promise<void>} when painted.
     */
    async function paintSplitThumb(page, canvas) {
      const base = page.getViewport({ scale: 1 })
      const cssWidth = Math.max(120, Math.min(760, Math.round(canvas.clientWidth || 220)))
      const ratio = Math.min(2, Math.max(1, Number(window.devicePixelRatio) || 1))
      const viewport = page.getViewport({ scale: (cssWidth * ratio) / base.width })
      canvas.width = Math.round(viewport.width)
      canvas.height = Math.round(viewport.height)
      await page.render({ canvasContext: canvas.getContext('2d'), viewport }).promise
    }

    /** Width of a split-panel thumbnail, in CSS pixels; 240 stays sharp at 2×. */
    const SPLIT_THUMB_WIDTH = 240

    /**
     * Width of the single-page preview a double-click opens, in CSS pixels. The
     * grid cannot show a scan's chapter number legibly, so the same Host image
     * route renders one page at reading size instead.
     */
    const SPLIT_PREVIEW_WIDTH = 1200

    /**
     * One cached split-panel page image. `version` is the PDF identity hash the
     * Host returned, so a re-imported file gets new URLs instead of old pages.
     * @param {string} bookId - book id.
     * @param {string} code - chapter code.
     * @param {number} page - 1-based page.
     * @param {number} width - CSS width.
     * @param {string} version - Host cache version.
     * @returns {string} absolute image URL.
     */
    function splitThumbUrl(bookId, code, page, width, version) {
      const query = new URLSearchParams({
        book: bookId,
        code,
        page: String(page),
        w: String(width),
      })
      if (typeof version === 'string' && version !== '') query.set('v', version)
      return new URL(`pdfdesk/pdf-thumb?${query.toString()}`, document.baseURI).href
    }

export {
  paintSplitThumb,
  SPLIT_THUMB_WIDTH,
  SPLIT_PREVIEW_WIDTH,
  splitThumbUrl,
}
