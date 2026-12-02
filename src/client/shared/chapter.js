/**
 * Chapter identity: the key both panes share and the reader URL every viewer
 * (reader, side preview, translation, split) builds from.
 * @module dsh-pdf-workbench/client/shared/chapter
 */

    /**
     * The reader's route for one chapter PDF. Every viewer builds its URL here,
     * so a document's URL is also the key of the shared document cache below.
     * @param {string} bookId - book id.
     * @param {string} code - chapter code.
     * @param {{ name?: string, variant?: string, rev?: number, retry?: number }} [options] - file variant and revisions.
     * @returns {string} the absolute URL.
     */
    function chapterPdfUrl(bookId, code, options) {
      const extra = options === undefined || options === null ? {} : options
      const query = new URLSearchParams({ book: bookId, code })
      if (typeof extra.name === 'string' && extra.name !== '') query.set('name', extra.name)
      if (extra.variant === 'translated' || extra.variant === 'overlay') query.set('variant', extra.variant)
      if (typeof extra.rev === 'number' && extra.rev > 0) query.set('rev', String(extra.rev))
      if (typeof extra.retry === 'number' && extra.retry > 0) query.set('retry', String(extra.retry))
      return new URL(`pdfdesk/pdf?${query.toString()}`, document.baseURI).href
    }

    /**
     * @param {string} bookId - book id.
     * @param {string} code - chapter code.
     * @returns {string} the chapter key both panes share.
     */
    function chapterKey(bookId, code) {
      return `${bookId}|${code}`
    }

export {
  chapterPdfUrl,
  chapterKey,
}
