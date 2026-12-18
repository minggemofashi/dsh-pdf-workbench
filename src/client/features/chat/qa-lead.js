/**
 * The QA answer's fixed lead sentence as its own bubble.
 *
 * A new QA answer starts with one standalone paragraph `你问的是……` followed by
 * a real blank line and the rest of the answer. Only that first paragraph is
 * split here; lists, tables, code fences and display-math blocks in the body
 * stay byte-for-byte intact. The scan protects blank lines inside fenced code
 * and display math so a formula is never mistaken for the paragraph break.
 * This pure helper never edits the stored message: callers use the pieces only
 * for display, while cards/actions keep their original message key.
 *
 * @module dsh-pdf-workbench/client/features/chat/qa-lead
 */
import { stripCardFence } from './card.js'

const LEAD_PREFIX = '你问的是'

/**
 * Split one settled QA assistant message into its lead paragraph and body.
 *
 * The input is the raw message text (including an optional protocol card
 * fence, which is removed first). It splits only when the first non-empty
 * paragraph starts with `你问的是` AND a top-level blank line separates it from
 * non-empty following text. Everything after that first boundary is returned
 * unchanged (trimmed at the outside); without a real blank line the message
 * stays one bubble, as do old messages that never used the fixed lead.
 * @param {unknown} text - raw settled assistant message text.
 * @returns {string[]} `[lead, body]` when split, otherwise `[visibleText]`.
 */
export function splitQaLead(text) {
  const visible = stripCardFence(text)
  const source = visible.replace(/^\uFEFF/gu, '').replace(/\r\n?/gu, '\n').trim()
  if (source === '') return [source]
  const lines = source.split('\n')
  let first = -1
  for (let index = 0; index < lines.length; index += 1) {
    if (lines[index].trim() !== '') {
      first = index
      break
    }
  }
  if (first < 0 || !lines[first].trimStart().startsWith(LEAD_PREFIX)) return [source]

  let fence = null
  let displayMath = false
  let boundary = -1
  for (let index = first + 1; index < lines.length; index += 1) {
    const sourceLine = lines[index]
    const trimmed = sourceLine.trim()
    if (fence !== null) {
      const close = trimmed.match(/^(`{3,}|~{3,})$/)
      if (close !== null && close[1][0] === fence.char && close[1].length >= fence.length) fence = null
      continue
    }
    if (displayMath) {
      if (trimmed.endsWith('$$')) displayMath = false
      continue
    }
    const fenceOpen = trimmed.match(/^(`{3,}|~{3,})/)
    if (fenceOpen !== null) {
      fence = { char: fenceOpen[1][0], length: fenceOpen[1].length }
      continue
    }
    if (trimmed.startsWith('$$')) {
      if (!(trimmed.length > 2 && trimmed.endsWith('$$'))) displayMath = true
      continue
    }
    if (trimmed === '') {
      boundary = index
      break
    }
  }
  if (boundary < 0) return [source]
  const lead = lines.slice(first, boundary).join('\n').trim()
  const body = lines.slice(boundary + 1).join('\n').trim()
  if (lead === '' || body === '' || !lead.startsWith(LEAD_PREFIX)) return [source]
  return [lead, body]
}
