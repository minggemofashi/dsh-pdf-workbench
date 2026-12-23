/**
 * Math delimiters shared by the Host HTML renderer and the chat renderer.
 *
 * Models write `\(…\)` / `\[…\]` as well as `$…$` / `$$…$$`. Both halves of the
 * plugin normalise the LaTeX-style pair to the renderer's own delimiters before
 * parsing, so the same answer renders the same way in a page and in a chat
 * bubble. This file is pure: no Node or DOM globals, imported by both the Host
 * and the browser bundle (like `shelf-tree.js`).
 *
 * @module dsh-pdf-workbench/host/domain/math-delimiters
 */

    /** Opening fence line: up to three spaces, ```` ``` ```` / `~~~`, then any info string. */
    const FENCE_OPEN = /^ {0,3}(`{3,}|~{3,})(.*)$/u
    /** Closing fence line: the same character, at least as long, nothing after it. */
    const FENCE_CLOSE = /^ {0,3}(`{3,}|~{3,})[ \t]*$/u

    /**
     * Length of the run of one character starting at `index`.
     * @param {string} text - source text.
     * @param {number} index - run start.
     * @param {string} character - repeated character.
     * @returns {number} the run length.
     */
    function runLength(text, index, character) {
      let length = 0
      while (text[index + length] === character) length += 1
      return length
    }

    /**
     * End of an inline code span that opens at `start`, or -1 when it never closes.
     * A span opens with a run of N backticks and closes with the next run of exactly
     * N backticks (CommonMark's rule), so a longer/shorter run is content.
     * @param {string} text - source text.
     * @param {number} start - index of the opening backtick run.
     * @param {number} length - length of that run.
     * @returns {number} index just after the closing run, or -1.
     */
    function codeSpanEnd(text, start, length) {
      let index = start + length
      while (index < text.length) {
        if (text[index] !== '`') {
          index += 1
          continue
        }
        const run = runLength(text, index, '`')
        if (run === length) return index + run
        index += run
      }
      return -1
    }

    /**
     * Closing `\)` of an inline `\(…\)`, respecting escaped backslashes.
     *
     * A run of backslashes before `)` closes only when its length is odd: `\)` is
     * the delimiter, `\\)` is a literal backslash plus a plain `)`. Inline math
     * stops at a line break, because the renderer's `$…$` rule is single-line.
     * @param {string} text - source text.
     * @param {number} from - first character after `\(`.
     * @returns {{ contentEnd: number, end: number } | null} content end and span end.
     */
    function findInlineMathClose(text, from) {
      let index = from
      while (index < text.length) {
        const character = text[index]
        if (character === '\n') return null
        if (character !== '\\') {
          index += 1
          continue
        }
        const run = runLength(text, index, '\\')
        if (run % 2 === 1 && text[index + run] === ')') {
          return { contentEnd: index + run - 1, end: index + run + 1 }
        }
        index += run
      }
      return null
    }

    /**
     * Closing `\]` of a display `\[…\]`, across lines and outside inline code.
     *
     * A run of backslashes before `]` closes only when its length is odd, exactly
     * like {@link findInlineMathClose}; code spans are copied through untouched.
     * @param {string} text - source text.
     * @param {number} from - first character after `\[`.
     * @returns {{ contentEnd: number, end: number } | null} content end and span end.
     */
    function findDisplayMathClose(text, from) {
      let index = from
      while (index < text.length) {
        const character = text[index]
        if (character === '`') {
          const run = runLength(text, index, '`')
          const end = codeSpanEnd(text, index, run)
          if (end !== -1) {
            index = end
            continue
          }
          index += run
          continue
        }
        if (character !== '\\') {
          index += 1
          continue
        }
        const run = runLength(text, index, '\\')
        if (run % 2 === 1 && text[index + run] === ']') {
          return { contentEnd: index + run - 1, end: index + run + 1 }
        }
        index += run
      }
      return null
    }

    /**
     * Rewrite `\(…\)` / `\[…\]` in one fenced-code-free text block.
     *
     * Existing `$…$` / `$$…$$` is copied as written; inline code spans are skipped;
     * an unclosed delimiter is left as written. Inline math is single-line, display
     * math may span lines.
     * @param {string} text - source text without fenced code.
     * @returns {string} the text with `$…$` / `$$…$$` delimiters.
     */
    function normalizeMathText(text) {
      let out = ''
      let cursor = 0
      let index = 0
      while (index < text.length) {
        const character = text[index]
        if (character === '`') {
          const run = runLength(text, index, '`')
          const end = codeSpanEnd(text, index, run)
          if (end !== -1) {
            index = end
            continue
          }
          index += run
          continue
        }
        if (character !== '\\') {
          index += 1
          continue
        }
        const run = runLength(text, index, '\\')
        if (run % 2 === 0) {
          index += run
          continue
        }
        const delimiter = index + run - 1
        const next = text[index + run]
        if (next === '(') {
          const close = findInlineMathClose(text, delimiter + 2)
          const content = close === null ? '' : text.slice(delimiter + 2, close.contentEnd).trim()
          if (close !== null && content !== '') {
            out += text.slice(cursor, delimiter) + '$' + content + '$'
            cursor = close.end
            index = close.end
            continue
          }
          index += run
          continue
        }
        if (next === '[') {
          const close = findDisplayMathClose(text, delimiter + 2)
          if (close !== null) {
            // Note cards put every body line inside a `>` callout. A display
            // pair that spans lines must keep that prefix on every generated
            // line; otherwise the closing `$$` falls out of the blockquote and
            // the whole formula prints as raw text (CB-51 follow-up).
            const lineStart = text.lastIndexOf('\n', delimiter) + 1
            const before = text.slice(lineStart, delimiter)
            const quoteMatch = /^((?: {0,3}>[ \t]?)+)[ \t]*$/u.exec(before)
            const quote = quoteMatch === null ? '' : quoteMatch[1]
            if (quote !== '') {
              const rawLines = text.slice(delimiter + 2, close.contentEnd).split('\n')
              const openingInline = rawLines[0].trim() !== ''
              const bare = quote.trimEnd()
              const stripped = rawLines.map(line => {
                if (line.startsWith(quote)) return line.slice(quote.length)
                if (line === bare) return ''
                if (line.startsWith(`${bare} `)) return line.slice(bare.length + 1)
                return line
              })
              while (stripped.length > 0 && stripped[0].trim() === '') stripped.shift()
              while (stripped.length > 0 && stripped[stripped.length - 1].trim() === '') stripped.pop()
              const body = stripped.join('\n').trim()
              if (body !== '') {
                const lines = body.split('\n')
                let replacement
                if (lines.length === 1) {
                  replacement = `$$${lines[0]}$$`
                } else {
                  const first = openingInline ? `$$${lines[0]}` : '$$'
                  const rest = lines.slice(openingInline ? 1 : 0).map(line => (
                    line.trim() === '' ? quote.trimEnd() : `${quote}${line}`
                  ))
                  replacement = [first, ...rest, `${quote}$$`].join('\n')
                }
                out += text.slice(cursor, delimiter) + replacement
                cursor = close.end
                index = close.end
                continue
              }
            } else {
              const content = text.slice(delimiter + 2, close.contentEnd).trim()
              if (content !== '') {
                const replacement = content.includes('\n') ? '$$\n' + content + '\n$$' : '$$' + content + '$$'
                out += text.slice(cursor, delimiter) + replacement
                cursor = close.end
                index = close.end
                continue
              }
            }
          }
          index += run
          continue
        }
        index += run
      }
      return out + text.slice(cursor)
    }

    /**
     * Normalise the LaTeX-style math delimiters models write into the renderer's
     * `$…$` / `$$…$$` pair.
     *
     * Only body text is touched: fenced code (```` ``` ```` / `~~~`) and inline code
     * spans are copied through unchanged, as is any delimiter whose backslash is
     * itself escaped (`\\(`). The pass is deterministic and rewrites nothing outside
     * a delimiter pair.
     * @param {string} source - Markdown text.
     * @returns {string} Markdown with the canonical math delimiters.
     */
    export function normalizeMathDelimiters(source) {
      const text = String(source ?? '')
      if (!text.includes('\\(') && !text.includes('\\[')) return text
      const lines = text.split('\n')
      const out = []
      let body = []
      let fence = null
      const flush = () => {
        if (body.length === 0) return
        out.push(...normalizeMathText(body.join('\n')).split('\n'))
        body = []
      }
      for (const line of lines) {
        if (fence !== null) {
          out.push(line)
          const close = FENCE_CLOSE.exec(line)
          if (close !== null && close[1][0] === fence.character && close[1].length >= fence.length) fence = null
          continue
        }
        const open = FENCE_OPEN.exec(line)
        if (open !== null) {
          flush()
          out.push(line)
          fence = { character: open[1][0], length: open[1].length }
          continue
        }
        body.push(line)
      }
      flush()
      return out.join('\n')
    }
