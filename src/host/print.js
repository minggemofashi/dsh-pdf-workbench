/**
 * The HTML print path: Markdown to a self-contained printable page.
 *
 * TeX is not required, and neither is the network: formulas are rendered in the
 * Host by the vendored KaTeX and the page inlines every style, font and image it
 * uses (see `html-render.js`). The browser's own print dialog produces the PDF.
 *
 * @module dsh-pdf-workbench/print
 */
import { renderMarkdownHtml } from './html-render.js'

/**
 * Render one Markdown product as the printable, self-contained page.
 *
 * The response shape of `POST /pdfdesk/print-page` is unchanged: this function
 * owns the whole document instead of wrapping a body rendered elsewhere.
 *
 * @param {string} title - document title shown in the browser tab / print header.
 * @param {string} markdown - the artifact's Markdown text.
 * @param {{ assetDir?: string, inlineFonts?: boolean }} [options] - image base directory and font inlining.
 * @returns {Promise<string>} a complete HTML document (no network references).
 */
export function printPageHtml(title, markdown, options = {}) {
  return renderMarkdownHtml(markdown, { ...options, title })
}
