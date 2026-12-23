/**
 * Composer attachments: the one data shape behind the chips above the input.
 *
 * A chip is `{ kind, id, label, payload }`. `kind` names the producer
 * (`question` from a 疑问 mark, `artifact` from the composer's own menu,
 * `quote` from a text selection in the chat or in a note/artifact page); `id`
 * is what dedupe and removal use; `label` is all the reader sees on the chip;
 * `payload` is the structured content that is hidden until send and expanded
 * read-only on demand. Every producer is an address, not a body: a quote's
 * payload is where the passage sits, never the passage.
 *
 * The sent prompt carries the whole list as one JSON block between two
 * markers. The composer never shows it, and the rendered user message strips
 * it again while keeping the parsed list for the quote row above the bubble.
 *
 * Pure (no React, no `window`), pinned by `test/attachments.test.mjs`.
 * @module dsh-pdf-workbench/client/features/chat/attachment-model
 */

    /** The delimiters of the hidden attachment block in one sent prompt. */
    const ATTACHMENT_CONTEXT_START = '〔输入框附件〕'

    const ATTACHMENT_CONTEXT_END = '〔/输入框附件〕'

    /** A trimmed string, or '' for anything else. */
    function textOf(value) {
      return typeof value === 'string' ? value.trim() : ''
    }

    /** A plain object, or {} for anything else. */
    function recordOf(value) {
      return value !== null && typeof value === 'object' && !Array.isArray(value) ? value : {}
    }

    /**
     * One payload as the store keeps it: shallow primitives only, so JSON
     * round-trips and a foreign object cannot smuggle a prototype in.
     * @param {unknown} value - the payload.
     * @returns {{[key: string]: string | number | boolean | null}} the clean payload.
     */
    function payloadOf(value) {
      const source = recordOf(value)
      /** @type {{[key: string]: string | number | boolean | null}} */
      const payload = {}
      for (const key of Object.keys(source)) {
        const item = source[key]
        if (typeof item === 'string' || typeof item === 'number' || typeof item === 'boolean' || item === null) {
          payload[key] = item
        }
      }
      return payload
    }

    /**
     * One attachment, or null when it has no kind or no id. The label falls
     * back to the id: a chip must always say something.
     * @param {unknown} value - the attachment.
     * @returns {{ kind: string, id: string, label: string, payload: object, preview: string } | null} the attachment.
     */
    function attachmentOf(value) {
      const record = recordOf(value)
      const kind = textOf(record.kind)
      const id = textOf(record.id)
      if (kind === '' || id === '') return null
      return {
        kind,
        id,
        label: textOf(record.label) || id,
        payload: payloadOf(record.payload),
        // Human detail: the crop path a question chip offers. The prompt
        // promotes the same path to `payload.image` (attachmentContextText),
        // because a plain page render does not show the reader's question box.
        preview: textOf(record.preview),
      }
    }

    /**
     * The dedupe/removal key of one attachment. Kind is part of it: a quote
     * and an artifact may legitimately reuse an id.
     * @param {{ kind?: unknown, id?: unknown }} attachment - the attachment.
     * @returns {string} the key, or '' when incomplete.
     */
    function attachmentKey(attachment) {
      const record = recordOf(attachment)
      const kind = textOf(record.kind)
      const id = textOf(record.id)
      return kind === '' || id === '' ? '' : `${kind}:${id}`
    }

    /**
     * Normalize one stored list: malformed items and duplicate keys are
     * dropped, first occurrence wins.
     * @param {unknown} value - the stored value.
     * @returns {Array<{ kind: string, id: string, label: string, payload: object, preview: string }>} the attachments.
     */
    function attachmentsOf(value) {
      if (!Array.isArray(value)) return []
      const seen = new Set()
      const attachments = []
      for (const item of value) {
        const attachment = attachmentOf(item)
        if (attachment === null) continue
        const key = attachmentKey(attachment)
        if (key === '' || seen.has(key)) continue
        seen.add(key)
        attachments.push(attachment)
      }
      return attachments
    }

    /**
     * Add one attachment unless its key is already present.
     * @param {unknown} list - the current list.
     * @param {unknown} attachment - the attachment to add.
     * @returns {Array<object>} a new list (the same items when already present).
     */
    function addAttachment(list, attachment) {
      const current = attachmentsOf(list)
      const incoming = attachmentsOf([attachment])
      if (incoming.length === 0) return current
      const key = attachmentKey(incoming[0])
      if (current.some(item => attachmentKey(item) === key)) return current
      return [...current, incoming[0]]
    }

    /**
     * Remove one attachment by its key.
     * @param {unknown} list - the current list.
     * @param {unknown} key - `kind:id`.
     * @returns {Array<object>} a new list.
     */
    function removeAttachment(list, key) {
      const wanted = textOf(key)
      if (wanted === '') return attachmentsOf(list)
      return attachmentsOf(list).filter(item => attachmentKey(item) !== wanted)
    }

    /**
     * One attachment as read-only detail text for the expanded chip and the
     * sent quote row. New kinds only need a branch here; the composer and the
     * prompt/render path stay untouched.
     * @param {unknown} attachment - one attachment.
     * @returns {string} the detail text.
     */
    function attachmentDetailText(attachment) {
      const item = attachmentOf(attachment)
      if (item === null) return ''
      const payload = item.payload
      if (item.kind === 'question') {
        const page = Math.round(Number(payload.page))
        const lines = []
        if (Number.isFinite(page) && page > 0) lines.push(`第 ${page} 页`)
        if (typeof payload.address === 'string' && payload.address !== '') lines.push(`地址：${payload.address}`)
        if (item.preview !== '') lines.push(`图片：${item.preview}`)
        return lines.length === 0 ? item.label : lines.join('\n')
      }
      if (item.kind === 'quote') {
        const address = typeof payload.address === 'string' ? payload.address.trim() : ''
        return address === '' ? item.label : `${item.label}\n地址：${address}`
      }
      if (item.kind === 'artifact') {
        const stem = typeof payload.stem === 'string' ? payload.stem.trim() : ''
        return stem === '' ? item.label : `${item.label}\n产物：${stem}`
      }
      // A future kind still opens: show its label and the JSON payload rather
      // than an empty panel.
      return `${item.label}\n${JSON.stringify(payload)}`
    }

    /* ------------------------------------------------------------- quotes -- */
    // A quote is the one chip whose label is not a name but the opening words
    // of what the reader selected. It still sends an address and never the
    // passage: the model looks the original up by address, exactly as it does
    // for a 疑问.

    /** How many characters of a quote its chip's label keeps. */
    const QUOTE_LABEL_CHARS = 12

    /** How many characters of a quote its stable id hashes. */
    const QUOTE_ID_CHARS = 24

    /**
     * One selected passage as plain text: whitespace runs collapsed to one
     * space, both ends trimmed, or '' for anything that is not a string. A
     * selection arrives with the page's own line breaks and indentation, and
     * neither belongs in a chip label or an id.
     * @param {unknown} value - the selected text.
     * @returns {string} the passage.
     */
    function quoteTextOf(value) {
      return typeof value === 'string' ? value.replace(/\s+/gu, ' ').trim() : ''
    }

    /**
     * The chip label of one quote: its first {@link QUOTE_LABEL_CHARS}
     * characters, cut with an ellipsis when there is more. Counted in code
     * points, not UTF-16 units, so a 12-character label cannot end on half a
     * character.
     * @param {unknown} value - the selected text.
     * @returns {string} the label.
     */
    function quoteLabelOf(value) {
      const text = quoteTextOf(value)
      const chars = Array.from(text)
      return chars.length > QUOTE_LABEL_CHARS ? `${chars.slice(0, QUOTE_LABEL_CHARS).join('')}…` : text
    }

    /**
     * A stable 32-bit FNV-1a hash of a quote's first {@link QUOTE_ID_CHARS}
     * characters, base36. Two selections of the same passage at the same
     * address share an id; a different passage, or the same words at another
     * address, does not. Memory-only, never stored anywhere else.
     * @param {unknown} value - the selected text.
     * @returns {string} the hash.
     */
    function quoteHashOf(value) {
      const text = Array.from(quoteTextOf(value)).slice(0, QUOTE_ID_CHARS).join('')
      let hash = 0x811c9dc5
      for (let index = 0; index < text.length; index += 1) {
        hash = Math.imul(hash ^ text.charCodeAt(index), 0x01000193) >>> 0
      }
      return hash.toString(36)
    }

    /**
     * One selected passage as the generic composer attachment.
     *
     * A quote is an address, not a body: the payload is where the passage sits
     * (`address`, and `page` when the caller knows it) and nothing else. The
     * label carries the passage's opening characters so the chip says which
     * words it means, but the passage itself never leaves the client and never
     * enters the prompt. Without any text there is nothing to quote.
     * @param {{ text?: unknown, address?: unknown, page?: unknown } | null} [quote] - the selection.
     * @returns {{ kind: 'quote', id: string, label: string, payload: { address: string, page?: number } } | null} the attachment, or null.
     */
    function quoteAttachmentOf(quote) {
      const record = recordOf(quote)
      const text = quoteTextOf(record.text)
      if (text === '') return null
      const address = textOf(record.address)
      const page = Math.round(Number(record.page))
      /** @type {{ address: string, page?: number, excerpt?: string, source?: string, bookId?: string, code?: string }} */
      const payload = { address }
      if (Number.isFinite(page) && page > 0) payload.page = page
      // A PDF selection is different from a DOM quote: its passage may have no
      // P4 address, and the user expects the model to read the selected words
      // themselves. Only this explicit opt-in carries the excerpt in the
      // hidden prompt payload; ordinary quotes keep their address-only shape.
      if (record.excerpt === true) {
        payload.excerpt = text
        payload.source = 'pdf'
        const bookId = textOf(record.bookId)
        const code = textOf(record.code)
        if (bookId !== '') payload.bookId = bookId
        if (code !== '') payload.code = code
      }
      return {
        kind: 'quote',
        id: `quote:${address}:${quoteHashOf(text)}`,
        label: quoteLabelOf(text),
        payload,
      }
    }

    /**
     * The one row a sent quote shows for one attachment: an optional leading
     * label plus the clickable address. A question names itself and points at
     * its page / P4 address; an artifact is an address already, so its row is
     * one link and no repeated name. Keeping the branch here leaves the quote
     * row itself kind-agnostic.
     * @param {unknown} attachment - one attachment.
     * @returns {{ label: string, text: string, title: string, link: boolean }} the row's parts; `link` is false when the row has nowhere to go, so it renders as plain text instead of a dead button.
     */
    function attachmentQuoteRow(attachment) {
      const item = attachmentOf(attachment)
      if (item === null) return { label: '', text: '', title: '', link: false }
      const payload = item.payload
      if (item.kind === 'artifact') {
        const stem = textOf(payload.stem)
        const name = stem === '' ? item.label : stem
        return { label: '', text: `产物：${name}`, title: name, link: true }
      }
      // A quote's label is the passage's opening words; the address is the one
      // place to go back to. Without an address the row is just those words and
      // there is nothing to open, so it must not look clickable.
      if (item.kind === 'quote') {
        const address = textOf(payload.address)
        return address === ''
          ? { label: '', text: item.label, title: item.label, link: false }
          : { label: item.label, text: address, title: address, link: true }
      }
      const page = Math.round(Number(payload.page))
      const address = textOf(payload.address)
      const where = Number.isFinite(page) && page > 0 ? `第 ${page} 页` : ''
      if (address !== '') return { label: item.label, text: address, title: address, link: true }
      if (where !== '') return { label: item.label, text: where, title: where, link: true }
      return { label: item.label, text: item.label, title: item.label, link: false }
    }

    /**
     * The hidden block one send carries: one JSON line with the generic shape,
     * so the model gets kind/id/label/payload without the composer ever showing
     * them. Only `kind`, `id`, `label` and `payload` go out. A question's
     * payload is its page and P4 address, plus the crop path as `image` when
     * the crop rendered: the user is asking about the framed region, and a
     * plain page render never draws that box. `preview` carries the same
     * picture path only for the chip's own human detail. An artifact's payload
     * is only its stem: the product is an address, never its body.
     * @param {unknown} list - the attachments.
     * @returns {string} the block, or '' without attachments.
     */
    function attachmentContextText(list) {
      const attachments = attachmentsOf(list)
      if (attachments.length === 0) return ''
      const lines = [
        ATTACHMENT_CONTEXT_START,
        '用户在输入框里附带了下面的内容（JSON；kind 是类型，question 的 payload 带本章 PDF 的物理页与 P4 地址，有裁图时带 image）：',
        JSON.stringify(attachments.map(item => ({
          kind: item.kind,
          id: item.id,
          label: item.label,
          // A question crop used to stay human-only. Promote it at the one
          // place the model is addressed, so old draft chips (which already
          // carry `preview`) also get their picture back.
          payload: item.kind === 'question' && item.preview !== '' && textOf(item.payload.image) === ''
            ? { ...item.payload, image: item.preview }
            : item.payload,
        }))),
      ]
      if (attachments.some(item => item.kind === 'question')) {
        if (attachments.some(item => item.kind === 'question' && (textOf(item.payload.image) !== '' || item.preview !== ''))) {
          lines.push('question 的 payload.image 是 Host 从 PDF 截下的框选区域图片（绝对路径）；回答前先用 read_image 看它，才能知道框住的原文。pdf_page 的整页图不会画出疑问框，不要只拿整页正文判断。payload.page 是 PDF 物理页，payload.address 是 P4 地址。若本会话没有 read_image 工具，先用 pdf_page 取整页，并在回答里明确说明看不到框选区域、请用户确认框住的是哪一处，不要猜。')
        }
        if (attachments.some(item => item.kind === 'question' && textOf(item.payload.image) === '' && item.preview === '')) {
          lines.push('没有 image 的 question 只有页号与 P4 地址；裁图不可用时先调 pdf_page 看那一页，若仍看不出框住的是哪一处，列出具体选项请用户确认，不要猜。')
        }
      }
      if (attachments.some(item => item.kind === 'artifact')) {
        lines.push('artifact 的 payload.stem 是本章产物的文件名去掉扩展名（.html 优先于 .pdf）；要看内容，自己去本章产物目录读这个文件。')
      }
      if (attachments.some(item => item.kind === 'quote')) {
        if (attachments.some(item => item.kind === 'quote' && typeof item.payload.excerpt === 'string' && item.payload.excerpt !== '')) {
          lines.push('PDF 选区 quote 的 payload.excerpt 是用户直接选中的原文全文，可直接据此回答；payload.page 是 PDF 物理页，payload.bookId/payload.code 是所在章节，payload.address 可能为空。')
        }
        if (attachments.some(item => item.kind === 'quote' && typeof item.payload.excerpt !== 'string')) {
          lines.push('quote 的 payload.address 是选区所在条目的 P4 地址（拿不到时是空串），label 是选区的开头几个字；选区正文不发过来，要看原文就按地址自己查，不要在回答里复述选区。')
        }
      }
      lines.push(ATTACHMENT_CONTEXT_END)
      return lines.join('\n')
    }

    /**
     * Put the hidden block ahead of the reader's own text for one prompt.
     * @param {unknown} text - the composer text.
     * @param {unknown} list - the attachments.
     * @returns {string} the prompt body.
     */
    function promptWithAttachments(text, list) {
      const body = textOf(text)
      const context = attachmentContextText(list)
      if (context === '') return body
      return body === '' ? context : `${context}\n\n${body}`
    }

    /**
     * Parse the hidden block back out of a sent message, for the quote row.
     * @param {unknown} value - the message text.
     * @returns {Array<object>} the attachments it carried ([] when none).
     */
    function parseAttachmentContext(value) {
      const text = typeof value === 'string' ? value : ''
      const start = text.indexOf(ATTACHMENT_CONTEXT_START)
      const end = start < 0 ? -1 : text.indexOf(ATTACHMENT_CONTEXT_END, start)
      if (start < 0 || end < 0) return []
      const body = text.slice(start + ATTACHMENT_CONTEXT_START.length, end)
      const line = body.split('\n').map(item => item.trim()).find(item => item.startsWith('['))
      if (line === undefined) return []
      try {
        return attachmentsOf(JSON.parse(line))
      } catch {
        return []
      }
    }

    /**
     * Remove every hidden block from a rendered message, leaving only the
     * reader's own words. A truncated block is cut to its opener.
     * @param {unknown} value - the message text.
     * @returns {string} the visible text.
     */
    function stripAttachmentContext(value) {
      let text = typeof value === 'string' ? value : ''
      for (;;) {
        const start = text.indexOf(ATTACHMENT_CONTEXT_START)
        if (start < 0) break
        const end = text.indexOf(ATTACHMENT_CONTEXT_END, start)
        if (end < 0) {
          text = text.slice(0, start)
          break
        }
        text = `${text.slice(0, start)}${text.slice(end + ATTACHMENT_CONTEXT_END.length)}`
      }
      return text.trim()
    }

    /**
     * The one-line summary the sent quote row shows.
     * @param {unknown} list - the attachments.
     * @returns {string} `引用：疑问 3、疑问 4`, or ''.
     */
    function attachmentSummary(list) {
      const attachments = attachmentsOf(list)
      if (attachments.length === 0) return ''
      const labels = attachments.map(item => item.label).join('、')
      return `引用：${labels}`
    }

export {
  ATTACHMENT_CONTEXT_END,
  ATTACHMENT_CONTEXT_START,
  QUOTE_LABEL_CHARS,
  addAttachment,
  attachmentContextText,
  attachmentDetailText,
  attachmentKey,
  attachmentOf,
  attachmentQuoteRow,
  attachmentSummary,
  attachmentsOf,
  parseAttachmentContext,
  promptWithAttachments,
  quoteAttachmentOf,
  quoteLabelOf,
  quoteTextOf,
  removeAttachment,
  stripAttachmentContext,
}
