/**
 * Composer attachments: the one data shape behind the chips above the input.
 *
 * A chip is `{ kind, id, label, payload }`. `kind` names the producer
 * (`question` from a 疑问 mark, `artifact` from the composer's own menu; a
 * `quote` producer can join without touching the composer); `id` is what
 * dedupe and removal use; `label` is all the reader sees on the chip;
 * `payload` is the structured content that is hidden until send and expanded
 * read-only on demand.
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
        // Human-only: the crop path (question) is never serialized into the
        // prompt. It exists so the expanded chip can offer the picture.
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

    /**
     * The one row a sent quote shows for one attachment: an optional leading
     * label plus the clickable address. A question names itself and points at
     * its page / P4 address; an artifact is an address already, so its row is
     * one link and no repeated name. Keeping the branch here leaves the quote
     * row itself kind-agnostic.
     * @param {unknown} attachment - one attachment.
     * @returns {{ label: string, text: string, title: string }} the row's parts.
     */
    function attachmentQuoteRow(attachment) {
      const item = attachmentOf(attachment)
      if (item === null) return { label: '', text: '', title: '' }
      const payload = item.payload
      if (item.kind === 'artifact') {
        const stem = textOf(payload.stem)
        const name = stem === '' ? item.label : stem
        return { label: '', text: `产物：${name}`, title: name }
      }
      const page = Math.round(Number(payload.page))
      const address = textOf(payload.address)
      const where = Number.isFinite(page) && page > 0 ? `第 ${page} 页` : ''
      if (address !== '') return { label: item.label, text: address, title: address }
      if (where !== '') return { label: item.label, text: where, title: where }
      return { label: item.label, text: item.label, title: item.label }
    }

    /**
     * The hidden block one send carries: one JSON line with the generic shape,
     * so the model gets kind/id/label/payload without the composer ever showing
     * them. Only `kind`, `id`, `label` and `payload` go out: `preview` is
     * human-only, and a question's payload is the page plus its P4 address —
     * the model opens the page itself when it needs the content. An artifact's
     * payload is only its stem: the product is an address, never its body.
     * @param {unknown} list - the attachments.
     * @returns {string} the block, or '' without attachments.
     */
    function attachmentContextText(list) {
      const attachments = attachmentsOf(list)
      if (attachments.length === 0) return ''
      const lines = [
        ATTACHMENT_CONTEXT_START,
        '用户在输入框里附带了下面的内容（JSON；kind 是类型，question 的 payload 是本章 PDF 的物理页与 P4 地址）：',
        JSON.stringify(attachments.map(item => ({
          kind: item.kind,
          id: item.id,
          label: item.label,
          payload: item.payload,
        }))),
      ]
      if (attachments.some(item => item.kind === 'question')) {
        lines.push('这是本章 PDF 的物理页定位；要看框里的内容，自己调 pdf_page 取那一页。')
      }
      if (attachments.some(item => item.kind === 'artifact')) {
        lines.push('artifact 的 payload.stem 是本章产物的文件名去掉扩展名（.html 优先于 .pdf）；要看内容，自己去本章产物目录读这个文件。')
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
  removeAttachment,
  stripAttachmentContext,
}
