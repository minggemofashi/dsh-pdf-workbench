/**
 * Per-general-Session attachment library transport and URL helpers (G3 slice).
 *
 * Uploads carry a base64 file body to the Host, which writes the file under the
 * plugin data folder; uploads are not mixed with chapter attachments. Files are
 * listed by filename only (search never reads their contents).
 *
 * @module dsh-pdf-workbench/client/features/general/attachments
 */
import { request } from '../../shared/api.js'
import { ATTACHMENT_CONTEXT_END, ATTACHMENT_CONTEXT_START } from '../chat/attachment-model.js'

    /** Mirrors the Host ceiling so the draft can reject oversized files before upload. */
    const MAX_GENERAL_ATTACHMENT_BYTES = 50 * 1024 * 1024
    const MAX_GENERAL_TEXT_ATTACHMENT_CHARS = 64 * 1024
    const MAX_GENERAL_TEXT_TOTAL_CHARS = 128 * 1024
    const GENERAL_TEXT_EXTENSIONS = new Set([
      'txt', 'md', 'markdown', 'json', 'jsonc', 'csv', 'tsv', 'tex', 'html', 'htm', 'css',
      'js', 'mjs', 'cjs', 'ts', 'tsx', 'jsx', 'py', 'yml', 'yaml', 'xml', 'svg', 'log', 'sql', 'sh', 'bat', 'ps1',
    ])
    /** Raster kinds the attachment read tool can surface to an image-capable model. */
    const GENERAL_IMAGE_EXTENSIONS = new Set(['png', 'jpg', 'jpeg', 'webp', 'gif', 'bmp', 'avif'])

    /**
     * Browser-side text-like classification for a draft attachment. This is a
     * conservative convenience only: non-text types are still saved/uploaded,
     * they are just not inlined into the prompt by this slice.
     * @param {File} file - draft file.
     * @returns {boolean} whether its UTF-8 text may be inlined.
     */
    function isGeneralTextAttachmentName(name) {
      const value = typeof name === 'string' ? name : ''
      const dot = value.lastIndexOf('.')
      return dot >= 0 && GENERAL_TEXT_EXTENSIONS.has(value.slice(dot + 1).toLowerCase())
    }

    function isGeneralTextAttachment(file) {
      const type = file !== null && file !== undefined && typeof file.type === 'string' ? file.type.toLowerCase() : ''
      if (type.startsWith('text/') || type === 'application/json' || type === 'application/xml' || type === 'application/javascript') return true
      const name = file !== null && file !== undefined && typeof file.name === 'string' ? file.name : ''
      return isGeneralTextAttachmentName(name)
    }

    /**
     * Classify one pending draft for warning text only. The Host remains the
     * authority for stored attachment kind; this mirrors the same raster
     * extension set so the composer can explain what the read tool will see.
     * @param {File} file - pending File.
     * @param {string} [name] - display name captured when the draft was added.
     * @returns {'text'|'pdf'|'image'|'binary'} the conservative draft kind.
     */
    function generalDraftAttachmentKind(file, name) {
      const value = typeof name === 'string' && name !== '' ? name : (typeof file?.name === 'string' ? file.name : '')
      const dot = value.lastIndexOf('.')
      const extension = dot >= 0 ? value.slice(dot + 1).toLowerCase() : ''
      const type = file !== null && file !== undefined && typeof file.type === 'string' ? file.type.toLowerCase() : ''
      if (GENERAL_IMAGE_EXTENSIONS.has(extension)) return 'image'
      if (isGeneralTextAttachment(file) || isGeneralTextAttachmentName(value)) return 'text'
      if (extension === 'pdf' || type === 'application/pdf') return 'pdf'
      if (type.startsWith('image/') && type !== 'image/svg+xml') return 'image'
      return 'binary'
    }

    /**
     * Derive conservative composer warnings from pending drafts and the exact
     * model's declared input modalities. Missing capability metadata is never
     * treated as support: image drafts warn until the model declares `image`.
     * @param {Array<{ file: File, name?: string }>} items - pending drafts.
     * @param {{ known?: boolean, inputModalities?: string[] | null } | null} capability - Host/model-probe result.
     * @returns {{ imageWarning: boolean, binaryNames: string[] }} warnings to display.
     */
    function generalDraftAttachmentWarnings(items, capability) {
      const list = Array.isArray(items) ? items : []
      let hasImage = false
      const binaryNames = []
      for (const item of list) {
        const kind = generalDraftAttachmentKind(item?.file, item?.name ?? item?.file?.name)
        if (kind === 'image') hasImage = true
        if (kind === 'binary') {
          const name = typeof item?.name === 'string' && item.name !== '' ? item.name : 'attachment'
          if (!binaryNames.includes(name)) binaryNames.push(name)
        }
      }
      const supportsImage = capability?.known === true && Array.isArray(capability.inputModalities)
        && capability.inputModalities.includes('image')
      return { imageWarning: hasImage && !supportsImage, binaryNames }
    }

    /**
     * Build the hidden per-message context carried alongside a prompt. Plain
     * text drafts are inlined with explicit per-file/total caps; PDFs, images
     * and other files only get a metadata line. The block uses the existing
     * input-attachment markers so chatMessages/stripAttachmentContext keeps it
     * out of the visible user bubble. Embedded marker strings are neutralised.
     * @param {Array<{ file: File, name: string, size: number }>} items - accepted draft attachments.
     * @returns {Promise<string>} hidden block, or '' when there are no items.
     */
    async function generalAttachmentContextText(items) {
      const list = Array.isArray(items) ? items : []
      if (list.length === 0) return ''
      const lines = [
        ATTACHMENT_CONTEXT_START,
        '用户在输入框里附带了下面的文件。文件已保存到当前通用会话的附件库；这里额外提供本次随消息一起发送的纯文本附件内容（只读；过长会截断，其它类型只有元数据）。',
        JSON.stringify(list.map((item, index) => ({
          kind: 'general-attachment', id: `draft-${index + 1}`, label: item.name,
          payload: { name: item.name, bytes: item.size, textIncluded: isGeneralTextAttachment(item.file) },
        }))),
      ]
      let remaining = MAX_GENERAL_TEXT_TOTAL_CHARS
      for (const item of list) {
        if (!isGeneralTextAttachment(item.file)) {
          lines.push(`[${item.name}] 非纯文本附件，本条消息未内联它的内容。`)
          continue
        }
        if (remaining <= 0) {
          lines.push(`[${item.name}] 本次文本附件总量已达上限，未内联内容。`)
          continue
        }
        let content = ''
        try { content = typeof item.file.text === 'function' ? await item.file.text() : '' } catch { content = '' }
        const limit = Math.min(MAX_GENERAL_TEXT_ATTACHMENT_CHARS, remaining)
        const truncated = content.length > limit
        const excerpt = content.slice(0, limit).replaceAll(ATTACHMENT_CONTEXT_START, '[附件标记已移除]').replaceAll(ATTACHMENT_CONTEXT_END, '[附件标记已移除]')
        remaining -= Math.min(content.length, limit)
        lines.push(`\n--- 附件 ${item.name}${truncated ? '（过长已截断）' : ''} ---\n${excerpt}`)
      }
      lines.push(ATTACHMENT_CONTEXT_END)
      return lines.join('\n')
    }

    /**
     * Read a browser File/Blob as bare base64 (no data URL prefix).
     * @param {Blob} file - browser file.
     * @returns {Promise<string>} base64 payload.
     */
    function readGeneralAttachmentBase64(file) {
      return new Promise((resolve, reject) => {
        const reader = new FileReader()
        reader.onload = () => {
          const value = typeof reader.result === 'string' ? reader.result : ''
          const comma = value.indexOf(',')
          resolve(comma >= 0 ? value.slice(comma + 1) : value)
        }
        reader.onerror = () => reject(reader.error !== null && reader.error !== undefined ? reader.error : new Error('file read failed'))
        reader.readAsDataURL(file)
      })
    }

    /**
     * List one Session's attachment metadata.
     * @param {string} sessionId - native Session id.
     * @returns {Promise<Array<{ name: string, kind: string, bytes: number, addedAt: number }>>} items.
     */
    async function generalAttachmentLibrary(sessionId) {
      const payload = await request('GET', `general/attachments?session=${encodeURIComponent(sessionId)}`)
      return {
        items: Array.isArray(payload.items) ? payload.items : [],
        dir: typeof payload.dir === 'string' ? payload.dir : '',
      }
    }

    /**
     * List one Session's attachment metadata (items only).
     * @param {string} sessionId - native Session id.
     * @returns {Promise<Array<{ name: string, kind: string, bytes: number, addedAt: number }>>} items.
     */
    async function listGeneralAttachmentFiles(sessionId) {
      return (await generalAttachmentLibrary(sessionId)).items
    }

    /**
     * Search attachment *names* (never file contents) for one Workspace.
     * The Host still returns rows from archived sessions; the caller filters
     * them through the selected active rows before showing any hit.
     * @param {string} workspaceId - selected Workspace id.
     * @param {string} query - keyword.
     * @returns {Promise<Array<{ sessionId: string, name: string }>>} filename hits.
     */
    async function searchGeneralAttachmentNames(workspaceId, query) {
      const text = typeof query === 'string' ? query.trim() : ''
      if (typeof workspaceId !== 'string' || workspaceId === '' || text === '') return []
      const payload = await request('GET', `general/attachments/search?workspaceId=${encodeURIComponent(workspaceId)}&q=${encodeURIComponent(text)}`)
      return Array.isArray(payload.items) ? payload.items : []
    }

    /**
     * Read-only web-tool readiness for one model provider (no toggle is implied).
     * @param {string} provider - currently selected model provider id.
     * @returns {Promise<{ search: boolean | null, fetch: boolean | null, known: boolean }>} readiness.
     */
    async function loadGeneralWebStatus(provider) {
      const payload = await request('GET', `general/web-status?provider=${encodeURIComponent(provider ?? '')}`)
      return {
        search: typeof payload.search === 'boolean' ? payload.search : null,
        fetch: typeof payload.fetch === 'boolean' ? payload.fetch : null,
        known: payload.known === true,
      }
    }

    /**
     * Read the selected model's declared input modalities from the Host's
     * public LLM metadata. Unknown/missing metadata stays unknown; never
     * inferred from the model name.
     * @param {string} provider - provider route id.
     * @param {string} model - exact model id.
     * @returns {Promise<{ known: boolean, inputModalities: string[] | null }>} capability.
     */
    async function loadGeneralModelCapabilities(provider, model) {
      const p = typeof provider === 'string' ? provider.trim() : ''
      const m = typeof model === 'string' ? model.trim() : ''
      if (p === '' || m === '') return { known: false, inputModalities: null }
      const payload = await request('GET', `general/model-capabilities?provider=${encodeURIComponent(p)}&model=${encodeURIComponent(m)}`)
      const modalities = Array.isArray(payload.inputModalities)
        ? [...new Set(payload.inputModalities.filter(value => value === 'text' || value === 'image'))]
        : null
      const known = payload.known === true && modalities !== null
      return { known, inputModalities: known ? modalities : null }
    }

    /**
     * Read-only active library overview (book/chapter titles only, no text).
     * @returns {Promise<{ library: object | null, books: Array<object> }>} overview.
     */
    async function loadGeneralLibraryOverview() {
      const payload = await request('GET', 'general/library-overview')
      return {
        library: payload.library !== null && typeof payload.library === 'object' ? payload.library : null,
        books: Array.isArray(payload.books) ? payload.books : [],
      }
    }

    /**
     * Read a text attachment from the current Session's own library for an
     * explicit "quote text" action. Binary/PDF/image attachments are refused.
     * @param {string} sessionId - native Session id.
     * @param {string} name - safe attachment basename from the list.
     * @param {number} [maxChars] - maximum characters kept.
     * @returns {Promise<{ text: string, truncated: boolean }>} excerpt.
     */
    async function readGeneralTextAttachmentExcerpt(sessionId, name, maxChars) {
      if (!isGeneralTextAttachmentName(name)) throw new Error('not a text attachment')
      const limit = typeof maxChars === 'number' && maxChars > 0 ? maxChars : MAX_GENERAL_TEXT_ATTACHMENT_CHARS
      const response = await fetch(generalAttachmentUrl(sessionId, name), { credentials: 'same-origin' })
      if (!response.ok) throw new Error(`HTTP ${response.status}`)
      const text = await response.text()
      return { text: text.slice(0, limit), truncated: text.length > limit }
    }

    /**
     * Ask the Host to extract text from a PDF stored in this Session's library.
     * Scanned/image-only PDFs reject with a host error; no OCR is attempted here.
     * @param {string} sessionId - native Session id.
     * @param {string} name - PDF attachment basename from the list.
     * @returns {Promise<{ text: string, truncated: boolean }>} extracted excerpt.
     */
    async function readGeneralPdfAttachmentExcerpt(sessionId, name) {
      const payload = await request('GET', `general/attachments/pdf-text?session=${encodeURIComponent(sessionId)}&name=${encodeURIComponent(name)}`)
      return {
        text: typeof payload.text === 'string' ? payload.text : '',
        truncated: payload.truncated === true,
      }
    }

    /**
     * Upload one file into its Session's library. Any file type is accepted.
     * @param {string} sessionId - native Session id.
     * @param {File} file - browser file.
     * @returns {Promise<object>} stored item.
     */
    async function uploadGeneralAttachmentFile(sessionId, file) {
      const data = await readGeneralAttachmentBase64(file)
      const payload = await request('POST', 'general/attachments', {
        sessionId,
        name: typeof file.name === 'string' && file.name !== '' ? file.name : 'attachment',
        data,
      }, 120000)
      return payload.item
    }

    /**
     * Delete one file from its Session's library.
     * @param {string} sessionId - native Session id.
     * @param {string} name - stored file name.
     * @returns {Promise<boolean>} whether a file was removed.
     */
    async function removeGeneralAttachmentFile(sessionId, name) {
      const payload = await request('POST', 'general/attachments/remove', { sessionId, name })
      return payload.removed === true
    }

    /**
     * Browser URL for an attachment's inline bytes (PDF/image/text or download).
     * @param {string} sessionId - native Session id.
     * @param {string} name - stored file name.
     * @returns {string} same-origin URL.
     */
    function generalAttachmentUrl(sessionId, name) {
      return `/pdfdesk/general/attachments/file?session=${encodeURIComponent(sessionId)}&name=${encodeURIComponent(name)}`
    }

    /**
     * Compact human-readable file size for the attachment row.
     * @param {number} bytes - size.
     * @returns {string} e.g. `1.2 MB`.
     */
    function generalAttachmentSize(bytes) {
      const value = Number(bytes)
      if (!Number.isFinite(value) || value < 0) return ''
      if (value < 1024) return `${Math.round(value)} B`
      if (value < 1024 * 1024) return `${(value / 1024).toFixed(1)} KB`
      return `${(value / (1024 * 1024)).toFixed(1)} MB`
    }

export {
  MAX_GENERAL_ATTACHMENT_BYTES,
  generalAttachmentContextText,
  generalDraftAttachmentKind,
  generalDraftAttachmentWarnings,
  isGeneralTextAttachmentName,
  isGeneralTextAttachment,
  readGeneralTextAttachmentExcerpt,
  readGeneralPdfAttachmentExcerpt,
  readGeneralAttachmentBase64,
  generalAttachmentLibrary,
  listGeneralAttachmentFiles,
  searchGeneralAttachmentNames,
  loadGeneralWebStatus,
  loadGeneralModelCapabilities,
  loadGeneralLibraryOverview,
  uploadGeneralAttachmentFile,
  removeGeneralAttachmentFile,
  generalAttachmentUrl,
  generalAttachmentSize,
}
