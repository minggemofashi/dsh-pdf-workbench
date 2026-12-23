/**
 * One chat message as human-readable content (T-20261211-02 C/D).
 *
 * The model answers in Markdown, and the raw text used to land in the bubble
 * verbatim: `$$…$$` stayed LaTeX, `**bold**` stayed asterisks, and a produced
 * file came out as `文件：[name](<absolute path>)`. This module turns that text
 * into a small, bounded view:
 *
 *   - paragraphs, h1–h3, bullet/ordered lists, quotes, fenced code and simple
 *     pipe tables;
 *   - `**bold**`, `*italic*`, `` `code` `` and `$…$` / `$$…$$` (KaTeX renders
 *     the maths when the caller passes the loaded instance, the source text
 *     stays otherwise);
 *   - `http(s)` links only — a `javascript:`/`data:` URL and a local path are
 *     never turned into a link; the one extra scheme is `pdfdesk-page:<n>`,
 *     the exam-review long form's link to a PDF page of this chapter, which
 *     becomes a button that calls `onOpenPage(n)` (never an href);
 *   - one WeChat-style file card for a produced PDF of this chapter. The
 *     reference is resolved against the chapter's product list, and only the
 *     resolved product name is ever passed to the caller, never a path from
 *     the model.
 *
 * Every string goes through React as a text node, so there is no raw HTML
 * path; the one `dangerouslySetInnerHTML` use lives in `overlayMathNode` and
 * carries KaTeX's own output for the formula source.
 * @module dsh-pdf-workbench/client/features/chat/message
 */

import { h, useState } from '../../shared/react.js'
import { overlayMathNode } from '../reader/overlay.js'
import { normalizeMathDelimiters } from '../../../host/domain/math-delimiters.js'
import { format } from '../../shared/locale.js'

    /** A fenced code block's opening/closing line. */
    const CHAT_FENCE = /^\s*```+\s*([^\s`]*)\s*$/u

    /** Inline tokens, longest/earliest alternatives first. No quote needs escaping. */
    const CHAT_INLINE = /(\$\$[\s\S]+?\$\$|\$[^\s$][^$\n]*?\$|`[^`\n]+`|\*\*[^*\n]+\*\*|__[^_\n]+__|\*[^*\n]+\*|_[^_\n]+_|!\[[^\n]*?\]\((?:[^()\n]|\([^()\n]*\))*\)|\[[^\]\n]+\]\((?:[^()\n]|\([^()\n]*\))*\)|https?:\/\/[^\s<>()]+)/gu

    /** `[label](url)` / `![alt](url)`, allowing one level of parentheses in the URL. */
    const CHAT_LINK = /^\[([^\]]*)\]\(((?:[^()]|\([^()]*\))*)\)$/u

    const CHAT_IMAGE = /^!\[([^\n]*?)\]\(((?:[^()\n]|\([^()\n]*\))*)\)$/u

    /** Every Markdown image in one text, including an alt text with `[0,1]`. */
    const CHAT_IMAGE_GLOBAL = /!\[([^\n]*?)\]\(((?:[^()\n]|\([^()\n]*\))*)\)/gu

    /**
     * The browser URL of one image the model put in an answer, or '' when the
     * reference is not a DSH attachment object or a math-figure cache file.
     *
     * The chat bubble runs in the browser and cannot read the disk. The Host's
     * local-image route serves exactly these two roots; an arbitrary absolute
     * path (or a foreign URL) keeps its alt text instead of becoming a request.
     * @param {unknown} value - the Markdown image destination.
     * @returns {string} the local route URL, or ''.
     */
    function chatImageSource(value) {
      const raw = String(value ?? '').trim().replace(/^<|>$/gu, '')
      if (raw === '') return ''
      const normalized = raw.replace(/\\/gu, '/')
      const absolute = /^[A-Za-z]:\//u.test(normalized) || normalized.startsWith('/')
      if (!absolute) return ''
      const attachment = /\/attachments\/v1\/objects\/[0-9a-f]{2}\/[0-9a-f]{64}$/iu.test(normalized)
      const figure = /\/math-figure\/cache\/[^/]+\.(?:png|webp|jpe?g|gif)$/iu.test(normalized)
      if (!attachment && !figure) return ''
      return `/pdfdesk/local-image?path=${encodeURIComponent(raw)}`
    }

    /**
     * The first local image in one answer, or null. Used when the answer is
     * saved into a note card, so the card can carry the figure with its text.
     * @param {unknown} text - the answer text.
     * @returns {{ alt: string, src: string } | null} the image.
     */
    function chatFirstImageOf(text) {
      const source = String(text ?? '')
      for (const match of source.matchAll(CHAT_IMAGE_GLOBAL)) {
        const alt = match[1]
        const src = match[2].trim().replace(/^<|>$/gu, '')
        if (chatImageSource(src) !== '') return { alt, src }
      }
      return null
    }

    /** The internal page-link scheme: `pdfdesk-page:37` (no URL, no host part). */
    const CHAT_PAGE_LINK = /^pdfdesk-page:([1-9][0-9]{0,5})$/u

    /**
     * The PDF page one `pdfdesk-page:` link names, or 0 when it names none.
     *
     * Only a bare decimal page number is accepted: no path, query, fragment or
     * other host. The caller never turns this into an href; it is a button.
     * @param {unknown} href - the Markdown link destination.
     * @returns {number} the page (1..999999), or 0.
     */
    function chatPageLinkPage(href) {
      const match = CHAT_PAGE_LINK.exec(typeof href === 'string' ? href.trim() : '')
      return match === null ? 0 : Number(match[1])
    }

    /** The canonical line `article_pdf` asks the model to paste. */
    const CHAT_FILE_LINE = /^文件\s*[：:]\s*\[([^\]]*)\]\(\s*(?:<([^>]*)>|([^)]*))\s*\)\s*$/u

    /** Extensions a chat file reference may name (the card list only has PDFs). */
    const CHAT_FILE_SUFFIX = /\.(?:pdf|md|docx|xlsx|pptx)$/iu

    /** How many `**`/`__`/`*`/`_` levels one inline run may nest before the rest is verbatim. */
    const CHAT_INLINE_MAX_DEPTH = 3

    /** Cheap file-name badge, same shape as the artifacts list's. */
    function chatFileBadge(name) {
      const match = /\.([^.\\/]+)$/u.exec(String(name ?? ''))
      if (match === null) return 'FILE'
      const extension = match[1].toUpperCase()
      return extension.length > 4 ? extension.slice(0, 4) : extension
    }

    /** A portable file name: both separators are accepted. */
    function chatBaseName(path) {
      const text = String(path ?? '').replace(/\\/gu, '/')
      return text.slice(text.lastIndexOf('/') + 1)
    }

    /** The stem that ties a product's formats together. */
    function chatStem(name) {
      return String(name ?? '').replace(/\.[^.]+$/u, '')
    }

    /**
     * One line of a message as a file reference, when it is one.
     *
     * The canonical form is `文件：[name](<path>)` with the path in angle
     * brackets (it may contain spaces). A model that paraphrases may instead
     * paste a bare path or `` `产物/…/name.pdf` ``; those are recognised too,
     * but the reference is still only a *candidate* — the caller resolves it
     * against the chapter's products before anything becomes clickable.
     * @param {string} line - one source line.
     * @returns {{ label: string, path: string, name: string } | null} the reference.
     */
    function chatFileReference(line) {
      const text = String(line ?? '').trim()
      if (text === '') return null
      const canonical = CHAT_FILE_LINE.exec(text)
      if (canonical !== null) {
        const label = canonical[1].trim()
        const path = String(canonical[2] ?? canonical[3] ?? '').trim()
        // A URL is a link, not a file of this chapter; the inline renderer owns it.
        if (/^https?:\/\//iu.test(path)) return null
        const name = label !== '' ? label : chatBaseName(path)
        return name === '' ? null : { label: name, path, name }
      }
      const code = /^`([^`]+)`$/u.exec(text)
      const path = code === null ? text : code[1].trim()
      if (path === '' || path.includes('://')) return null
      if (!/[\\/]/u.test(path) || !CHAT_FILE_SUFFIX.test(path)) return null
      const name = chatBaseName(path)
      return name === '' ? null : { label: name, path, name }
    }

    /**
     * Resolve a parsed reference against the chapter's produced files.
     *
     * The whitelist is what makes the card safe: a reference the host does not
     * list (another chapter's file, a path the model invented, a stale product)
     * never becomes a button. Name, stem and the reference's basename all match.
     * @param {{ label: string, path: string, name: string } | null} reference - parsed line.
     * @param {Array<{ name?: string }>} products - this chapter's produced files.
     * @returns {{ name: string } | null} the product to open, or null.
     */
    function chatFileProduct(reference, products) {
      if (reference === null || !Array.isArray(products)) return null
      const wanted = new Set()
      for (const value of [reference.name, reference.label, chatBaseName(reference.path)]) {
        if (typeof value !== 'string' || value === '') continue
        wanted.add(value.toLowerCase())
        wanted.add(chatStem(value).toLowerCase())
      }
      if (wanted.size === 0) return null
      for (const product of products) {
        if (product === null || typeof product !== 'object') continue
        if (typeof product.name !== 'string' || product.name === '') continue
        const name = product.name.toLowerCase()
        if (wanted.has(name) || wanted.has(chatStem(product.name).toLowerCase())) return { name: product.name }
      }
      return null
    }

    /**
     * Whether a settled assistant text really renders a produced-file card.
     *
     * The answer treatment is earned by the same whitelist as the card itself:
     * a path the host did not list stays plain text and cannot turn a row into
     * an answer.
     * @param {unknown} text - the message text.
     * @param {Array<{ name?: string }>} products - this chapter's produced files.
     * @returns {boolean} true when at least one block resolves to a real product.
     */
    function chatHasFileCard(text, products) {
      const blocks = chatMessageBlocks(typeof text === 'string' ? text : '')
      return blocks.some(block => block.kind === 'file'
        && chatFileProduct(block.reference, products) !== null)
    }

    /** Split one pipe-table row into trimmed cells. */
    function chatTableRow(line) {
      let text = String(line ?? '').trim()
      if (text.startsWith('|')) text = text.slice(1)
      if (text.endsWith('|')) text = text.slice(0, -1)
      return text.split('|').map(cell => cell.trim())
    }

    /** Whether a line is a Markdown table separator (`|---|:--:|`). */
    function chatTableSeparator(line) {
      const text = String(line ?? '').trim()
      if (!text.includes('|')) return false
      const cells = chatTableRow(text)
      return cells.length > 0 && cells.every(cell => /^:?-{2,}:?$/u.test(cell))
    }

    /**
     * Split one message's text into block descriptors. Pure; the React renderer
     * below is the only consumer that needs `h`. The LaTeX-style `\(…\)` /
     * `\[…\]` pair is normalised to `$…$` / `$$…$$` first, by the same shared
     * module the Host HTML renderer uses (code spans and escaped backslashes
     * stay untouched).
     * @param {unknown} text - the message text.
     * @returns {Array<object>} blocks, in source order.
     */
    function chatMessageBlocks(text) {
      const source = normalizeMathDelimiters(String(text === null || text === undefined ? '' : text).replace(/\r\n?/gu, '\n'))
      const lines = source.split('\n')
      const blocks = []
      let index = 0
      /** Whether this line starts a block that must not be folded into a paragraph. */
      const startsBlock = line => {
        if (line === undefined) return false
        if (line.trim() === '') return true
        if (CHAT_FENCE.test(line) || /^\s*#{1,3}\s+/u.test(line) || /^\s*>/u.test(line)) return true
        if (/^\s*\$\$/u.test(line)) return true
        if (/^\s*(?:[-*+]|\d+[.)])\s+/u.test(line)) return true
        if (line.includes('|') && chatTableSeparator(line)) return true
        return chatFileReference(line) !== null
      }
      while (index < lines.length) {
        const line = lines[index]
        if (line.trim() === '') {
          index += 1
          continue
        }
        const fence = CHAT_FENCE.exec(line)
        if (fence !== null) {
          const body = []
          index += 1
          while (index < lines.length && !/^\s*```+\s*$/u.test(lines[index])) {
            body.push(lines[index])
            index += 1
          }
          if (index < lines.length) index += 1
          blocks.push({ kind: 'code', lang: fence[1], text: body.join('\n') })
          continue
        }
        const heading = /^\s*(#{1,3})\s+(.+?)\s*#*\s*$/u.exec(line)
        if (heading !== null) {
          blocks.push({ kind: 'heading', level: heading[1].length, text: heading[2] })
          index += 1
          continue
        }
        const oneLineMath = /^\s*\$\$(.+?)\$\$\s*$/u.exec(line)
        if (oneLineMath !== null) {
          blocks.push({ kind: 'math', latex: oneLineMath[1].trim() })
          index += 1
          continue
        }
        if (/^\s*\$\$/u.test(line)) {
          const latex = [line.replace(/^\s*\$\$\s*/u, '')]
          index += 1
          while (index < lines.length && !/\$\$\s*$/u.test(lines[index])) {
            latex.push(lines[index])
            index += 1
          }
          if (index < lines.length) {
            latex.push(lines[index].replace(/\s*\$\$\s*$/u, ''))
            index += 1
          }
          blocks.push({ kind: 'math', latex: latex.join('\n').trim() })
          continue
        }
        if (/^\s*>/u.test(line)) {
          const quote = []
          while (index < lines.length && /^\s*>/u.test(lines[index])) {
            quote.push(lines[index].replace(/^\s*>\s?/u, ''))
            index += 1
          }
          blocks.push({ kind: 'quote', lines: quote })
          continue
        }
        const bullet = /^\s*[-*+]\s+(.+)$/u.exec(line)
        const numbered = /^\s*\d+[.)]\s+(.+)$/u.exec(line)
        if (bullet !== null || numbered !== null) {
          const ordered = bullet === null
          const items = []
          while (index < lines.length) {
            const nextBullet = ordered ? null : /^\s*[-*+]\s+(.+)$/u.exec(lines[index])
            const nextNumbered = ordered ? /^\s*\d+[.)]\s+(.+)$/u.exec(lines[index]) : null
            const match = ordered ? nextNumbered : nextBullet
            if (match === null) break
            items.push(match[1].trim())
            index += 1
          }
          blocks.push({ kind: 'list', ordered, items })
          continue
        }
        if (line.includes('|') && index + 1 < lines.length && chatTableSeparator(lines[index + 1])) {
          const header = chatTableRow(line)
          const rows = []
          index += 2
          while (index < lines.length && lines[index].trim() !== '' && lines[index].includes('|')) {
            rows.push(chatTableRow(lines[index]))
            index += 1
          }
          blocks.push({ kind: 'table', header, rows })
          continue
        }
        const reference = chatFileReference(line)
        if (reference !== null) {
          blocks.push({ kind: 'file', reference, raw: line })
          index += 1
          continue
        }
        const paragraph = [line]
        index += 1
        while (index < lines.length && !startsBlock(lines[index])) {
          paragraph.push(lines[index])
          index += 1
        }
        blocks.push({ kind: 'paragraph', lines: paragraph })
      }
      return blocks
    }

    /**
     * Tokenise one inline run. Pure, so the link/URL/`|` rules can be tested
     * without React. `type` is `text`, `code`, `strong`, `em`, `link` or `math`.
     * @param {unknown} text - one line or cell.
     * @returns {Array<object>} inline parts.
     */
    function chatInlineParts(text) {
      const source = String(text === null || text === undefined ? '' : text)
      const parts = []
      let cursor = 0
      for (const match of source.matchAll(CHAT_INLINE)) {
        const index = match.index
        if (index > cursor) parts.push({ type: 'text', text: source.slice(cursor, index) })
        const token = match[0]
        cursor = index + token.length
        if (token.startsWith('$$') && token.endsWith('$$') && token.length > 4) {
          parts.push({ type: 'math', latex: token.slice(2, -2).trim(), display: false })
        } else if (token.startsWith('$') && token.endsWith('$') && token.length > 2) {
          parts.push({ type: 'math', latex: token.slice(1, -1).trim(), display: false })
        } else if (token.startsWith('`') && token.endsWith('`') && token.length > 2) {
          parts.push({ type: 'code', text: token.slice(1, -1) })
        } else if (token.startsWith('**') && token.endsWith('**') && token.length > 4) {
          parts.push({ type: 'strong', text: token.slice(2, -2) })
        } else if (token.startsWith('__') && token.endsWith('__') && token.length > 4) {
          parts.push({ type: 'strong', text: token.slice(2, -2) })
        } else if (token.startsWith('*') && token.endsWith('*') && token.length > 2) {
          parts.push({ type: 'em', text: token.slice(1, -1) })
        } else if (token.startsWith('_') && token.endsWith('_') && token.length > 2) {
          parts.push({ type: 'em', text: token.slice(1, -1) })
        } else if (token.startsWith('![')) {
          const image = CHAT_IMAGE.exec(token)
          if (image === null) parts.push({ type: 'text', text: token })
          else parts.push({ type: 'image', alt: image[1], src: image[2].trim().replace(/^<|>$/gu, '') })
        } else if (token.startsWith('[')) {
          const link = CHAT_LINK.exec(token)
          if (link === null) {
            parts.push({ type: 'text', text: token })
            continue
          }
          const href = link[2].trim()
          const page = chatPageLinkPage(href)
          if (page > 0) {
            parts.push({ type: 'page-link', label: link[1], page, href })
          } else if (/^https?:\/\/[^\s]+$/iu.test(href)) {
            parts.push({ type: 'link', label: link[1], href })
          } else {
            // A local path or an unsupported scheme (`javascript:`, `data:`,
            // `file:`) keeps only the human-readable label. No href is made.
            parts.push({ type: 'text', text: link[1] })
          }
        } else {
          const href = token.replace(/[.,;:]+$/u, '')
          parts.push({ type: 'link', label: href, href })
        }
      }
      if (cursor < source.length) parts.push({ type: 'text', text: source.slice(cursor) })
      return parts
    }

    /** One display formula or KaTeX source, in a block wrapper. */
    function chatMathBlock(latex, katex, key) {
      return h('div', {
        key,
        'data-chat-math': 'display',
        style: { overflowX: 'auto', textAlign: 'center' },
      }, overlayMathNode(katex, latex, true, `${key}-math`))
    }

    /**
     * One inline image: the bubble shows it at its own aspect ratio and opens
     * the existing lightbox shell on click. The source is already the Host's
     * local-image URL; this component never reads a path from the model.
     * @param {{ src: string, alt?: string }} props - the resolved image.
     * @returns {import('react').ReactElement} the image control.
     */
    function ChatImage(props) {
      const [open, setOpen] = useState(false)
      const label = typeof props.alt === 'string' && props.alt.trim() !== '' ? props.alt.trim() : '图片'
      return h('span', {
        className: 'md-chat-image-wrap',
        style: { display: 'inline-block', maxWidth: '100%', verticalAlign: 'top' },
      },
        h('button', {
          type: 'button',
          className: 'md-chat-image-button',
          title: label,
          'aria-label': label,
          style: {
            display: 'block',
            maxWidth: '100%',
            padding: 0,
            border: 0,
            background: 'transparent',
            cursor: 'zoom-in',
          },
          onClick: () => setOpen(true),
        }, h('img', {
          className: 'md-chat-image',
          src: props.src,
          alt: label,
          loading: 'lazy',
          decoding: 'async',
          draggable: false,
          style: {
            display: 'block',
            maxWidth: '100%',
            height: 'auto',
            borderRadius: '8px',
            border: '1px solid var(--pdf-border)',
            background: 'var(--pdf-bg)',
          },
        })),
        open ? h('div', {
          className: 'md-split-backdrop md-split-lightbox',
          role: 'presentation',
          onMouseDown: event => {
            if (event.target === event.currentTarget) setOpen(false)
          },
        }, h('div', {
          className: 'md-split-lightbox-panel',
          role: 'dialog',
          'aria-modal': 'true',
          'aria-label': label,
        },
          h('div', { className: 'md-split-lightbox-head' },
            h('h3', { className: 'md-env-title' }, label),
            h('button', {
              type: 'button',
              className: 'md-btn md-btn-small md-btn-ghost',
              'aria-label': format('modalClose'),
              title: format('modalClose'),
              onClick: () => setOpen(false),
            }, '×')),
          h('div', { className: 'md-split-lightbox-body' },
            h('img', {
              className: 'md-split-lightbox-image',
              src: props.src,
              alt: label,
              draggable: false,
              decoding: 'async',
            })))) : null)
    }

    /**
     * Inline nodes for one line/cell: text is escaped by React, maths by KaTeX.
     *
     * Emphasis is tokenised *again* from its own source, so the Markdown inside
     * it behaves like the same Markdown outside it: `**特征公式 $\mathrm{Ind}_H^G W$**`
     * typesets the formula, `` **`code`** `` keeps its code span, `**[a](url)**`
     * keeps the link whitelist. `depth` bounds that recursion — past
     * `CHAT_INLINE_MAX_DEPTH` the run is emitted verbatim, so a pathological
     * source can never nest without end.
     * @param {unknown} text - one line or cell.
     * @param {{ katex?: object | null, products?: Array<{ name: string }>, onOpenFile?: Function, onOpenPage?: Function, openLabel?: string }} options - the loaded KaTeX, this chapter's products and the page-jump callback.
     * @param {string} keyPrefix - React key prefix for this run.
     * @param {number} [depth] - emphasis nesting level; `0` (default) at the call site.
     * @returns {Array<any>} nodes.
     */
    function chatInlineNodes(text, options, keyPrefix, depth) {
      const level = typeof depth === 'number' ? depth : 0
      if (level >= CHAT_INLINE_MAX_DEPTH) return [String(text === null || text === undefined ? '' : text)]
      return chatInlineParts(text).map((part, index) => {
        const key = `${keyPrefix}-${index}`
        if (part.type === 'code') {
          return h('code', {
            key,
            style: {
              padding: '1px 4px',
              borderRadius: '4px',
              background: 'var(--pdf-bg-sub)',
              fontSize: '12px',
              fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace',
            },
          }, part.text)
        }
        if (part.type === 'strong' || part.type === 'em') {
          const tag = part.type
          return h(tag, { key }, chatInlineNodes(part.text, options, `${key}-${tag}`, level + 1))
        }
        if (part.type === 'image') {
          const source = chatImageSource(part.src)
          return source === ''
            ? h('span', { key, className: 'md-chat-image-alt' }, part.alt)
            : h(ChatImage, { key, src: source, alt: part.alt })
        }
        if (part.type === 'math') return overlayMathNode(options.katex, part.latex, part.display, key)
        if (part.type === 'link') {
          return h('a', {
            key,
            href: part.href,
            target: '_blank',
            rel: 'noopener noreferrer',
            style: { color: 'var(--pdf-accent)', textDecoration: 'underline' },
          }, part.label)
        }
        if (part.type === 'page-link') {
          // An internal page jump, not a URL: a button keeps the address bar
          // clean and never lets the model invent href schemes.
          return h('button', {
            key,
            type: 'button',
            className: 'md-chat-page-link',
            'data-chat-page': String(part.page),
            style: {
              display: 'inline',
              padding: 0,
              border: 'none',
              background: 'transparent',
              color: 'var(--pdf-accent)',
              textDecoration: 'underline',
              font: 'inherit',
              cursor: 'pointer',
            },
            onClick: () => {
              if (typeof options.onOpenPage === 'function') options.onOpenPage(part.page)
            },
          }, part.label)
        }
        return part.text
      })
    }

    /** A paragraph's lines, with the source's soft line breaks kept. */
    function chatParagraphNodes(lines, options, key) {
      const nodes = []
      lines.forEach((line, lineIndex) => {
        if (lineIndex > 0) nodes.push(h('br', { key: `${key}-br-${lineIndex}` }))
        nodes.push(...chatInlineNodes(line, options, `${key}-l${lineIndex}`))
      })
      return h('p', { key, style: { margin: 0 } }, nodes)
    }

    /** The produced-file card: badge, name and the existing 打开 verb. */
    function chatFileCard(product, options, key) {
      const label = typeof options.openLabel === 'string' ? options.openLabel : ''
      const onOpen = typeof options.onOpenFile === 'function' ? options.onOpenFile : null
      return h('button', {
        key,
        type: 'button',
        className: 'md-btn md-chat-file md-flux-artifact',
        'data-chat-file': product.name,
        title: label === '' ? product.name : `${label}：${product.name}`,
        'aria-label': label === '' ? product.name : `${label}：${product.name}`,
        onClick: () => {
          if (onOpen !== null) onOpen(product)
        },
      },
        h('span', { className: 'md-flux-artifact-type', 'aria-hidden': 'true' },
          h('small', null, 'FILE'),
          h('strong', null, chatFileBadge(product.name))),
        h('span', { className: 'md-flux-artifact-info' },
          h('span', { className: 'md-flux-artifact-kicker', 'aria-hidden': 'true' }, 'OUTPUT / ANSWER FILE'),
          h('span', { className: 'md-flux-artifact-name' }, product.name)),
        label === ''
          ? null
          : h('span', { className: 'md-flux-artifact-action' },
            label,
            h('span', { className: 'md-flux-artifact-arrow', 'aria-hidden': 'true' }, '↗')))
    }

    /** Render one block descriptor as a React element. */
    function chatBlockNode(block, options, key) {
      if (block.kind === 'code') {
        return h('pre', {
          key,
          style: {
            margin: 0,
            padding: '8px',
            borderRadius: '6px',
            background: 'var(--pdf-bg-sub)',
            overflowX: 'auto',
            fontSize: '12px',
            lineHeight: 1.5,
          },
        }, h('code', null, block.text))
      }
      if (block.kind === 'heading') {
        return h(`h${block.level}`, {
          key,
          style: { margin: 0, fontSize: block.level === 1 ? '15px' : '14px', fontWeight: 600, lineHeight: 1.5 },
        }, chatInlineNodes(block.text, options, `${key}-h`))
      }
      if (block.kind === 'math') return chatMathBlock(block.latex, options.katex, key)
      if (block.kind === 'quote') {
        return h('blockquote', {
          key,
          style: {
            margin: 0,
            paddingLeft: '8px',
            borderLeft: '3px solid var(--pdf-border)',
            color: 'var(--pdf-text-sub)',
          },
        }, block.lines.map((line, index) => (index === 0
          ? chatInlineNodes(line, options, `${key}-q${index}`)
          : [h('br', { key: `${key}-qbr-${index}` }), ...chatInlineNodes(line, options, `${key}-q${index}`)])))
      }
      if (block.kind === 'list') {
        return h(block.ordered ? 'ol' : 'ul', {
          key,
          style: { margin: 0, paddingLeft: '20px' },
        }, block.items.map((item, index) => h('li', {
          key: `${key}-i${index}`,
          style: { margin: '0 0 2px' },
        }, chatInlineNodes(item, options, `${key}-i${index}`))))
      }
      if (block.kind === 'table') {
        return h('div', { key, style: { overflowX: 'auto' } },
          h('table', {
            style: { borderCollapse: 'collapse', fontSize: '12px' },
          },
            h('thead', null, h('tr', null, block.header.map((cell, index) => h('th', {
              key: `${key}-h${index}`,
              style: { border: '1px solid var(--pdf-border)', padding: '4px 8px', textAlign: 'left' },
            }, chatInlineNodes(cell, options, `${key}-h${index}`))))),
            block.rows.length === 0 ? null : h('tbody', null, block.rows.map((row, rowIndex) => h('tr', { key: `${key}-r${rowIndex}` },
              row.map((cell, cellIndex) => h('td', {
                key: `${key}-r${rowIndex}c${cellIndex}`,
                style: { border: '1px solid var(--pdf-border)', padding: '4px 8px', textAlign: 'left' },
              }, chatInlineNodes(cell, options, `${key}-r${rowIndex}c${cellIndex}`)))))))
        )
      }
      if (block.kind === 'file') {
        const product = chatFileProduct(block.reference, options.products)
        if (product !== null && typeof options.onOpenFile === 'function') return chatFileCard(product, options, key)
        // Not a produced file of this chapter: keep the line as plain text, so
        // an invented path never becomes a clickable dead link.
        return chatParagraphNodes([block.raw], options, key)
      }
      return chatParagraphNodes(block.lines, options, key)
    }

    /**
     * One message as React nodes: block-level markdown, inline markdown,
     * formulas and the produced-file card.
     * @param {unknown} text - the message text.
     * @param {{ katex?: object|null, products?: Array<{ name: string }>, onOpenFile?: Function, onOpenPage?: Function, openLabel?: string }} [options] - the loaded KaTeX, this chapter's products, the open verb and the page jump.
     * @returns {Array<any>} nodes, one per block.
     */
    function chatMessageNodes(text, options) {
      const settings = options !== null && typeof options === 'object' ? options : {}
      return chatMessageBlocks(text).map((block, index) => chatBlockNode(block, settings, `b${index}`))
    }

export {
  chatBaseName,
  chatFileBadge,
  chatFileProduct,
  chatFileReference,
  chatFirstImageOf,
  chatHasFileCard,
  chatImageSource,
  chatInlineNodes,
  chatInlineParts,
  chatMessageBlocks,
  chatMessageNodes,
  chatPageLinkPage,
}
