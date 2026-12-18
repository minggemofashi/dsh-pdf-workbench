/**
 * Read-only access to one general Session's own attachment library.
 *
 * The tool is visible only to non-trashed general sessions and resolves the
 * library from the calling agent id, so one conversation can never read another
 * conversation's files. It only lists/reads; upload/remove stay browser UI
 * actions. PDF support is text-layer only (no OCR) and images are returned as
 * native image blocks.
 *
 * @module dsh-pdf-workbench/general-attachment-tool
 */
import { readFile } from 'node:fs/promises'
import { extname, join } from 'node:path'

import { generalAttachmentDir, listGeneralAttachments } from './stores/general-attachments.js'

/** The registered model-facing tool name. */
export const GENERAL_ATTACHMENT_TOOL_NAME = 'general_attachment_read'

const MAX_ATTACHMENT_CHARS = 32000
const IMAGE_TYPES = {
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp',
  gif: 'image/gif', bmp: 'image/bmp', avif: 'image/avif',
}

/**
 * @param {{
 *   root: string | (() => string | Promise<string>),
 *   runText: (script: string, args: string[]) => Promise<string>,
 *   script: string,
 *   saveImage: (file: {data: Buffer, mediaType: string, name: string}) => Promise<object>,
 *   applies: (sessionId: string) => boolean | Promise<boolean>,
 * }} deps - attachment library root and Host bridges.
 * @returns {object} a ToolDefinition.
 */
export function createGeneralAttachmentTool(deps) {
  const { root, runText, script, saveImage, applies } = deps

  async function currentRoot() {
    return typeof root === 'function' ? await root() : root
  }

  async function readPdf(item, path) {
    const raw = await runText(script, [path])
    const parsed = JSON.parse(String(raw))
    const pages = Array.isArray(parsed?.pages) ? parsed.pages : []
    let text = ''
    let truncated = false
    for (const page of pages) {
      if (page === null || typeof page !== 'object' || typeof page.text !== 'string' || page.text.trim() === '') continue
      const piece = `第 ${Number(page.page) || 1} 页\n${page.text.trim()}\n\n`
      if (text.length + piece.length > MAX_ATTACHMENT_CHARS) {
        text += piece.slice(0, Math.max(0, MAX_ATTACHMENT_CHARS - text.length))
        truncated = true
        break
      }
      text += piece
    }
    if (text.trim() === '') return { ok: false, action: 'read', name: item.name, error: '这个 PDF 没有可提取的文字层（可能是扫描件）；当前只读工具不会 OCR。' }
    return {
      ok: true, action: 'read', kind: 'pdf', name: item.name, bytes: item.bytes,
      truncated: truncated || text.length >= MAX_ATTACHMENT_CHARS, text: text.trim(),
      citation: `附件《${item.name}》（PDF 文字层）`,
    }
  }

  /**
   * @param {unknown} args - model arguments.
   * @param {{agent?: {id: string}}} exec - calling agent.
   * @returns {Promise<object>} JSON value, or an image value for render.
   */
  async function execute(args, exec) {
    const record = args !== null && typeof args === 'object' && !Array.isArray(args) ? args : {}
    const action = typeof record.action === 'string' && record.action.trim() !== '' ? record.action.trim() : 'list'
    const sessionId = exec !== null && exec !== undefined && exec.agent !== undefined && typeof exec.agent.id === 'string' ? exec.agent.id : ''
    try {
      if (sessionId === '') throw new Error('没有可用的通用会话身份。')
      const base = await currentRoot()
      const dir = generalAttachmentDir(base, sessionId)
      const items = await listGeneralAttachments(base, sessionId)
      if (action === 'list') {
        return {
          ok: true, action: 'list', dir, total: items.length,
          items: items.map(item => ({ name: item.name, kind: item.kind, bytes: item.bytes, addedAt: item.addedAt })),
          note: '这是当前会话自己的附件库；用 action=read 加 name 读取文本、PDF 文字层或查看图片。',
        }
      }
      if (action !== 'read') return { ok: false, action, error: '可用 action：list、read。' }
      const wanted = typeof record.name === 'string' ? record.name.trim() : ''
      const item = items.find(entry => entry.name === wanted)
      if (item === undefined) {
        return { ok: false, action: 'read', error: '当前会话附件库里没有这个文件；先用 action=list 查看 name。', name: wanted }
      }
      const path = join(dir, item.name)
      if (item.kind === 'text') {
        const bytes = await readFile(path)
        let text = bytes.toString('utf8')
        const truncated = text.length > MAX_ATTACHMENT_CHARS
        if (truncated) text = text.slice(0, MAX_ATTACHMENT_CHARS)
        return {
          ok: true, action: 'read', kind: 'text', name: item.name, bytes: item.bytes, truncated,
          text, citation: `附件《${item.name}》`,
        }
      }
      if (item.kind === 'pdf') return await readPdf(item, path)
      const extension = extname(item.name).slice(1).toLowerCase()
      const mediaType = IMAGE_TYPES[extension]
      if (item.kind === 'image' && mediaType !== undefined) {
        const data = await readFile(path)
        const image = await saveImage({ data, mediaType, name: item.name })
        return { ok: true, action: 'read', kind: 'image', name: item.name, bytes: item.bytes, image, citation: `附件《${item.name}》（图片）` }
      }
      return {
        ok: false, action: 'read', kind: item.kind, name: item.name, bytes: item.bytes,
        error: '这个附件类型不能直接读取正文；只返回了文件信息。文本/PDF 文字层/常见图片可读。',
      }
    } catch (error) {
      return { ok: false, action, error: String(error !== null && typeof error === 'object' && error.message ? error.message : error) }
    }
  }

  return {
    name: GENERAL_ATTACHMENT_TOOL_NAME,
    description: '列出或读取当前通用会话自己的附件库，只读、不会上传或删除文件。先用 action=list 查看本会话附件库目录和文件（name/kind/bytes）；再用 action=read 加 name 读取纯文本文件、PDF 的文字层（不 OCR，无文字层会明确说明），或查看常见图片。其它二进制只返回文件信息。回答时注明附件名作为来源；这是当前会话自己的库，不要尝试读其它会话。',
    parameters: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['list', 'read'], description: 'list=列出本会话附件库；read=按 name 读取一个附件。' },
        name: { type: 'string', description: 'action=read 时的附件文件名，逐字取自 action=list。' },
      },
      required: ['action'],
      additionalProperties: false,
    },
    output: {
      schema: {
        type: 'object',
        properties: { ok: { type: 'boolean' }, action: { type: 'string' }, image: { type: 'object', additionalProperties: true } },
        required: ['ok', 'action'],
        additionalProperties: true,
      },
      render: (args, value) => {
        if (value !== null && typeof value === 'object' && value.action === 'read' && value.image !== null && typeof value.image === 'object') {
          return [
            { type: 'text', text: `${value.citation ?? `附件《${value.name ?? ''}》`}` },
            { type: 'image', attachment: value.image },
          ]
        }
        return [{ type: 'text', text: JSON.stringify(value) }]
      },
    },
    execute,
    applies,
  }
}
