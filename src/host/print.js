/**
 * The HTML print path: Markdown to a self-contained printable page.
 *
 * TeX is not required, and neither is the network: formulas are rendered in the
 * Host by the vendored KaTeX and the page inlines every style, font and image it
 * uses (see `html-render.js`). The browser's own print dialog produces the PDF.
 *
 * `markdownToHtml` is the pre-2026-12 shallow parser. It stays exported only
 * until S2 removes the old path; `printPageHtml` no longer uses it.
 *
 * @module dsh-pdf-workbench/print
 */
import { renderMarkdownHtml } from './html-render.js'

/**
 * Escape text for HTML body content.
 * @param {string} text - raw text.
 * @returns {string} escaped text.
 */
function escapeHtml(text) {
  return String(text)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
}

/**
 * Escape one attribute value.
 * @param {string} text - raw text.
 * @returns {string} escaped value.
 */
function escapeAttr(text) {
  return escapeHtml(text).replaceAll('"', '&quot;')
}

/**
 * Inline Markdown: code spans, emphasis, links and images. Everything is
 * escaped first, so a Markdown file cannot inject markup.
 * @param {string} raw - one line of Markdown.
 * @returns {string} inline HTML.
 */
function inline(raw) {
  let text = escapeHtml(raw)
  text = text.replace(/`([^`]+)`/g, (_, code) => `<code>${code}</code>`)
  text = text.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
  text = text.replace(/(^|[^*])\*([^*\n]+)\*/g, '$1<em>$2</em>')
  text = text.replace(/~~([^~]+)~~/g, '<del>$1</del>')
  text = text.replace(/!\[([^\]]*)\]\(([^)\s]+)\)/g, '<img alt="$1" src="$2">')
  text = text.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, '<a href="$2">$1</a>')
  return text
}

/**
 * Markdown to the simple HTML the old print page needed. Kept for callers and
 * tests that still pin the shallow parser's output; the print page itself now
 * renders through `renderMarkdownHtml` (table/callout/math/TOC aware).
 * @param {string} markdown - the file's text.
 * @returns {string} the article body.
 * @deprecated use `renderMarkdownHtml`/`renderMarkdownFragment` instead.
 */
export function markdownToHtml(markdown) {
  const lines = String(markdown ?? '').replace(/\r\n?/g, '\n').split('\n')
  const out = []
  let list = ''
  const closeList = () => {
    if (list === '') return
    out.push(`</${list}>`)
    list = ''
  }
  const startsBlock = line => /^\s*(#{1,6}\s|```|>|[-*+]\s|\d+[.)]\s)/.test(line)
  let index = 0
  while (index < lines.length) {
    const line = lines[index]
    const fence = /^\s*```(\S*)\s*$/.exec(line)
    if (fence !== null) {
      closeList()
      const language = fence[1]
      index += 1
      const code = []
      while (index < lines.length && !/^\s*```\s*$/.test(lines[index])) {
        code.push(lines[index])
        index += 1
      }
      index += 1
      out.push(`<pre><code${language === '' ? '' : ` class="language-${escapeAttr(language)}"`}>${escapeHtml(code.join('\n'))}</code></pre>`)
      continue
    }
    const heading = /^(#{1,6})\s+(.*)$/.exec(line)
    if (heading !== null) {
      closeList()
      const level = heading[1].length
      out.push(`<h${level}>${inline(heading[2])}</h${level}>`)
      index += 1
      continue
    }
    if (/^\s*([-*_])\s*\1\s*\1[\s\-_*]*$/.test(line)) {
      closeList()
      out.push('<hr>')
      index += 1
      continue
    }
    const quote = /^\s*>\s?(.*)$/.exec(line)
    if (quote !== null) {
      closeList()
      const body = []
      while (index < lines.length) {
        const inner = /^\s*>\s?(.*)$/.exec(lines[index])
        if (inner === null) break
        body.push(inline(inner[1]))
        index += 1
      }
      out.push(`<blockquote>${body.join('<br>')}</blockquote>`)
      continue
    }
    const bullet = /^\s*[-*+]\s+(.*)$/.exec(line)
    const ordered = /^\s*\d+[.)]\s+(.*)$/.exec(line)
    if (bullet !== null || ordered !== null) {
      const tag = bullet !== null ? 'ul' : 'ol'
      if (list !== tag) {
        closeList()
        out.push(`<${tag}>`)
        list = tag
      }
      out.push(`<li>${inline((bullet ?? ordered)[1])}</li>`)
      index += 1
      continue
    }
    if (/^\s*$/.test(line)) {
      closeList()
      index += 1
      continue
    }
    closeList()
    const paragraph = []
    while (index < lines.length && !/^\s*$/.test(lines[index]) && !startsBlock(lines[index])) {
      paragraph.push(lines[index])
      index += 1
    }
    out.push(`<p>${paragraph.map(inline).join('\n')}</p>`)
  }
  closeList()
  return out.join('\n')
}

/**
 * Render one Markdown product as the printable, self-contained page.
 *
 * The response shape of `POST /pdfdesk/print-page` is unchanged: this function
 * now owns the whole document instead of wrapping a body rendered elsewhere.
 *
 * @param {string} title - document title shown in the browser tab / print header.
 * @param {string} markdown - the artifact's Markdown text.
 * @param {{ assetDir?: string, inlineFonts?: boolean }} [options] - image base directory and font inlining.
 * @returns {Promise<string>} a complete HTML document (no network references).
 */
export function printPageHtml(title, markdown, options = {}) {
  return renderMarkdownHtml(markdown, { ...options, title })
}
