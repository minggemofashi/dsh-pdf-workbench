/**
 * One note card's reload (2026-12-15): regenerate the guide content of exactly
 * one card with one short, direct model call.
 *
 * The chapter note task (`note-task.js`) is the wrong tool for a single broken
 * formula: it owns the chapter's single-flight slot, a hidden agent session and
 * a whole batch write. A reload is deliberately smaller:
 *
 *   - the request names one address; the Host reads that chapter's source and
 *     notebook, takes the address's own source excerpt (the scan chapter's page
 *     text for that address), the card's current `guide-card` block(s) and the
 *     optional KaTeX errors the page collected, and nothing else;
 *   - the model is the current default (`agentOptions(null)`), called directly
 *     through `llm.stream` with the high reasoning effort when the model
 *     advertises it — no global default changes, no agent session, no note task
 *     registry and no chapter `sessions.json`;
 *   - the reply is one `guide-card` block, checked with `validateNoteCards`
 *     against the same chapter source and the exact target address; one
 *     validation retry is allowed, never more;
 *   - only the target card's `guide-card` blocks are replaced. The first old
 *     `guide-card` slot keeps its block id and position (so block-level pruning
 *     and the card's own hidden/deleted/review state survive); every other block
 *     (`figure`, `qa`, `exercise`, `guide-gap`, `guide-derivation`, `walk`,
 *     `check`, …) and every other card stays byte for byte as it was;
 *   - any failure before the single atomic `writeNotebook` writes nothing.
 *
 * This module is the pure prompt/validation/merge half plus the one I/O
 * function the route calls. It never imports the note task's runner
 * (`startNoteTask`); only its read-only source reader and scan-page slicer are
 * reused so the address space and the page text agree with the note page.
 *
 * @module dsh-pdf-workbench/note-card-reload
 */
import { randomUUID } from 'node:crypto'

import { buildNoteIndex, isNoteAddress, NOTE_TITLE_LIMIT, validateNoteCards } from './note-cards.js'
import { describeNoteCardErrors, readNotePreviewSource, sliceChapterTextByPages } from './note-task.js'
import { cardOf, readNotebook, writeNotebook } from './stores/notebook.js'

/**
 * The action id the note page's 重载 button posts over the bridge. The renderer
 * (`html-render.js`), the client whitelist (`address-bridge.js`) and this
 * module's route share the one spelling; it is not a chat action.
 */
export const RELOAD_CARD_ACTION = 'reload-card'

/** Most bytes of the target address's own source excerpt that ride in the prompt. */
export const NOTE_RELOAD_SOURCE_MAX_BYTES = 6 * 1024

/**
 * Most bytes of the card's current `guide-card` JSON that ride in the prompt.
 * A card whose guide content is larger is refused before any model call: the
 * reload must see the whole current guide to replace it, and silently feeding
 * the model a clipped version could lose text.
 */
export const NOTE_RELOAD_GUIDE_MAX_BYTES = 12 * 1024

/** Most bytes of page-collected KaTeX errors that ride in the prompt. */
export const NOTE_RELOAD_KATEX_MAX_BYTES = 2 * 1024

/** Ceiling for the assembled prompt, in UTF-8 bytes. */
export const NOTE_RELOAD_PROMPT_MAX_BYTES = 24 * 1024

/** Most characters a model reply may carry before it is refused as runaway. */
export const NOTE_RELOAD_OUTPUT_MAX_CHARS = 64 * 1024

/** Output-token budget of the one short model call. */
export const NOTE_RELOAD_MAX_TOKENS = 6 * 1024

/** Wall-clock budget of one reload's model call. */
export const NOTE_RELOAD_TIMEOUT_MS = 90 * 1000

/**
 * The reasoning effort requested when the current model advertises it. Reload
 * stays a bounded, minimal correction of one existing guide card; it does not
 * discover new definitions or add cards.
 */
export const NOTE_RELOAD_REASONING_EFFORT = 'high'

/** One initial attempt plus at most one validation retry. */
export const NOTE_RELOAD_MAX_ATTEMPTS = 2

/** Most bytes of a reload request body (address + a bounded KaTeX report). */
export const NOTE_RELOAD_BODY_MAX_BYTES = 32 * 1024

/**
 * Whether a value is a plain object.
 * @param {unknown} value - candidate.
 * @returns {boolean} true for a record.
 */
function isRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

/**
 * A string, or '' for anything else.
 * @param {unknown} value - candidate.
 * @returns {string} the string.
 */
function textOf(value) {
  return typeof value === 'string' ? value : ''
}

/**
 * A trimmed string, or '' for anything else.
 * @param {unknown} value - candidate.
 * @returns {string} the trimmed string.
 */
function trimOf(value) {
  return textOf(value).trim()
}

/**
 * The message of a thrown value.
 * @param {unknown} error - thrown value.
 * @returns {string} a short message.
 */
function messageOf(error) {
  if (error !== null && error !== undefined && typeof error === 'object'
    && typeof error.message === 'string' && error.message !== '') return error.message
  return String(error ?? '')
}

/**
 * One refusal the route turns into `fail(status, code, message)`.
 * @param {number} status - HTTP status.
 * @param {string} code - stable machine code.
 * @param {string} message - human-readable message.
 * @returns {{ ok: false, status: number, code: string, message: string }} the refusal.
 */
function refusal(status, code, message) {
  return { ok: false, status, code, message }
}

/**
 * The longest prefix of `text` whose UTF-8 size fits in `limit` bytes.
 * Iteration is by code point, so a surrogate pair is never split.
 * @param {string} text - the text.
 * @param {number} limit - the byte ceiling.
 * @returns {string} the clipped text.
 */
export function clipUtf8(text, limit) {
  const value = typeof text === 'string' ? text : ''
  const budget = Number.isFinite(limit) && limit > 0 ? Math.trunc(limit) : 0
  if (Buffer.byteLength(value, 'utf8') <= budget) return value
  let out = ''
  let size = 0
  for (const char of value) {
    const bytes = Buffer.byteLength(char, 'utf8')
    if (size + bytes > budget) break
    out += char
    size += bytes
  }
  return out
}

/* ----------------------------------------------------------- the context -- */

/**
 * The card's current guide content: every `guide-card` block, reduced to the
 * fields a model may rewrite (`type`, optional `intent`, `text`, `fields`).
 * Host-owned keys (`id`, `createdAt`, `source`) and every other block type are
 * deliberately left out — neither belongs in the prompt.
 * @param {unknown} blocks - the card's stored blocks.
 * @returns {object[]} the guide snapshot, in card order.
 */
export function reloadGuideSnapshot(blocks) {
  const out = []
  for (const block of Array.isArray(blocks) ? blocks : []) {
    if (!isRecord(block) || block.type !== 'guide-card') continue
    const snapshot = { type: 'guide-card' }
    if (typeof block.intent === 'string' && block.intent !== '') snapshot.intent = block.intent
    if (typeof block.text === 'string') snapshot.text = block.text
    const fields = isRecord(block.fields) ? block.fields : {}
    const kept = {}
    for (const [key, value] of Object.entries(fields)) {
      if (typeof value === 'string' && value.trim() !== '') kept[key] = value
    }
    if (Object.keys(kept).length > 0) snapshot.fields = kept
    out.push(snapshot)
  }
  return out
}

/**
 * The one address's own source excerpt for the prompt.
 *
 * A scan chapter has no reliable statement record; the task's own rule is to
 * serve the page the address sits on, so that page's text is sliced out of the
 * chosen OCR text. Every other chapter uses the address's own source record
 * (`statement` for a theorem, the steps for a proof, `text` for a step, the
 * caption for a figure/table) and never another address's record. The excerpt
 * is clipped to {@link NOTE_RELOAD_SOURCE_MAX_BYTES} bytes.
 * @param {{ page?: number, record?: object }} entry - the address's `buildNoteIndex` entry.
 * @param {{ scan?: boolean, text?: string } | null} chosen - the chapter's chosen text.
 * @returns {{ text: string, kind: 'scan-page' | 'source' | 'none', page: number, truncated: boolean }} the excerpt.
 */
export function reloadSourceExcerpt(entry, chosen) {
  const value = isRecord(entry) ? entry : {}
  const page = Math.max(0, Math.round(Number(value.page) || 0))
  if (isRecord(chosen) && chosen.scan === true && typeof chosen.text === 'string' && page > 0) {
    const sliced = sliceChapterTextByPages(chosen.text, page, page)
    const body = sliced.marked === true ? trimOf(sliced.text) : ''
    if (body !== '') {
      const text = clipUtf8(body, NOTE_RELOAD_SOURCE_MAX_BYTES)
      return { text, kind: 'scan-page', page, truncated: text.length < body.length }
    }
  }
  const record = isRecord(value.record) ? value.record : {}
  const parts = []
  if (Array.isArray(record.steps)) {
    for (const step of record.steps) {
      if (!isRecord(step)) continue
      const body = trimOf(step.text)
      if (body === '') continue
      const number = Number(step.n)
      parts.push(Number.isFinite(number) && number > 0 ? `步骤 ${Math.trunc(number)}：${body}` : body)
    }
  }
  if (parts.length === 0) {
    // A theorem's `statement` already is its body; the later fields are only
    // fallbacks for the record families that carry no statement.
    for (const key of ['statement', 'text', 'content', 'body', 'caption', 'description']) {
      const body = trimOf(record[key])
      if (body !== '') {
        parts.push(body)
        break
      }
    }
  } else {
    const body = trimOf(record.text)
    if (body !== '') parts.push(body)
  }
  const body = parts.join('\n\n').trim()
  if (body === '') return { text: '', kind: 'none', page, truncated: false }
  const text = clipUtf8(body, NOTE_RELOAD_SOURCE_MAX_BYTES)
  return { text, kind: 'source', page, truncated: text.length < body.length }
}

/**
 * The one-turn prompt that asks for this card's replacement guide content.
 *
 * It carries only: the target address / label, that address's source excerpt,
 * the target card's current `guide-card` JSON, and the optional KaTeX errors.
 * No other card, no chapter text, no notebook projection and no chat history
 * enter the prompt — the point of a reload is a small bounded call.
 * @param {{
 *   address: string,
 *   title?: string,
 *   page?: number,
 *   example?: boolean,
 *   guideBlocks?: object[],
 *   sourceText?: string,
 *   sourceKind?: 'scan-page' | 'source' | 'none',
 *   sourceTruncated?: boolean,
 *   katexErrors?: string,
 * }} input - the bounded reload context.
 * @returns {string} the prompt.
 */
export function reloadCardPrompt(input) {
  const value = isRecord(input) ? input : {}
  const address = trimOf(value.address)
  const title = trimOf(value.title).slice(0, NOTE_TITLE_LIMIT)
  const page = Math.max(0, Math.round(Number(value.page) || 0))
  const example = value.example === true
  const guide = reloadGuideSnapshot(value.guideBlocks)
  const current = JSON.stringify(guide)
  const source = trimOf(value.sourceText)
  const sourceKind = value.sourceKind === 'scan-page' ? 'scan-page' : value.sourceKind === 'source' ? 'source' : 'none'
  const katex = trimOf(value.katexErrors)
  const lines = [
    `只重写下面这一张数学笔记卡（address: ${address}）的 guide 内容；只输出用于替换它的 JSON，不要解释、不要 Markdown 围栏、不要写文件。`,
    '输出格式：{"address":"<地址>","blocks":[{"type":"guide-card",...}]}',
    `- address 必须原样照抄：${address}。只写这一张卡，绝不能写其它地址，也不能带入其它卡片的内容。`,
    '- 只输出一个 guide-card 块，不要输出 qa、figure、exercise、guide-gap、guide-derivation、walk、check 等块；这张卡上的插图、答疑、习题等其它块由程序原样保留。',
    '- 以「当前 guide 内容」为基础做最小必要修改：只修正有错误的地方（尤其是 LaTeX 公式），正确的内容、结构、加粗尽量原样保留；不要扩写、不要改写原有结论、不要补入原文没有的内容。原卡已有的 a)/b)/c)、(i)(ii)(iii)、1) 2) 3)、（a）（b）等并列条件/步骤必须保留原有分段（每项单独一行，JSON 字符串里用 \\n 分隔），重写时不要把并列条件压成一行或一句；**如果**、**则** 等引导词也各自独立成行，不要无故重排原文。',
    '- 句内短式只用单个 $…$；$$…$$ 前后必须是换行、独占一行，绝不能夹在句子中间；不得输出裸 $ 或未配对的 $$（反例：`平移算子：$$T_{t_0}$$ 如果…`；正例：句内写 `平移算子 $T_{t_0}$ 满足…`，或让 `$$…$$` 独占一行）。公式沿用 $…$（行内）或独占一行的 $$…$$（独立式子）；禁止 \\(...\\) / \\[...\\]。LaTeX 反斜杠按 JSON 规则转义（如 \\frac 写成 \\\\frac）。上标/下标超过一个字符时用花括号包住：写 \\int_c^{\\tilde{\\omega}}，不要写 \\int_c^\\tilde{\\omega}。正文引号用「」或『』，不要写 ASCII 双引号。',
  ]
  if (example) {
    lines.push('- 这是「例」卡：guide-card 只写两样：fields.name（4–8 字短名，概括这个例子的关键结论或现象）与 fields.example（一句话，≤200 字：只写这条定理的哪一条/哪个条件、用在哪一步、于是得到什么，可带 1–2 个关键式子；不要复述题面、不要写计算过程）；不要写 text、condition、conclusion、trigger。')
  } else {
    lines.push('- guide-card 只写两样：fields.name（4–8 字短名）与 text（按书上原文整理：从正文抄起，不要编号题头，不解释、不缩写、不补话；原文有几个自然段就分几段，段间写 \\n；关键条件、结论、术语用 **…** 加粗）；不要写 condition、conclusion、trigger、example。')
  }
  lines.push('- 不要输出 id、createdAt、source 等程序字段。')
  lines.push('')
  lines.push(`条目：${title === '' ? address : title}${page > 0 ? ` · 第 ${page} 页` : ''}`)
  lines.push('')
  lines.push(sourceKind === 'scan-page'
    ? `【对应原文：该地址所在第 ${page} 页的页面文本（只含这一页；可能已截断）】`
    : '【对应原文/来源（只含这一条地址；可能已截断）】')
  lines.push(source === '' ? '（没有可用的原文片段：请只依据当前 guide 内容修正错误，不要编造新内容）' : source)
  if (source !== '' && value.sourceTruncated === true) {
    lines.push(`（原文太长，上面只保留了前 ${NOTE_RELOAD_SOURCE_MAX_BYTES} 字节；不要据此补写后面没有给出的内容。）`)
  }
  lines.push('')
  lines.push('【当前这张卡要替换的 guide 内容（JSON，其他块不在其中）】')
  lines.push(current)
  lines.push('')
  if (katex !== '') {
    lines.push('【本页渲染当前卡片时的 KaTeX 报错（来自页面，可能已截断）】')
    lines.push(katex)
  } else {
    lines.push('【KaTeX 报错】页面没有提供报错；仍请检查当前 guide 内容里的 LaTeX 语法。')
  }
  lines.push('')
  lines.push(`只输出替换后的 JSON 对象（address 必须为 ${address}），不要输出其它文字。`)
  return lines.join('\n')
}

/**
 * The one retry prompt: the same bounded context plus what the last output got
 * wrong. The invalid output itself is not echoed (the error message names the
 * rule, never another card's content).
 * @param {string} prompt - the original prompt.
 * @param {string} problem - a short description of the validation failure.
 * @returns {string} the retry prompt.
 */
export function reloadRetryPrompt(prompt, problem) {
  return `${prompt}\n\n【上一次输出未通过校验，请修正后重新输出】\n${problem}\n只输出修正后的完整 JSON 对象，不要解释，不要重复上一次的错误。`
}

/* ------------------------------------------------------------- the reply -- */

/**
 * Find the first balanced `{...}` that parses as an object, ignoring braces
 * inside JSON strings. Bounded to a handful of opening braces so a hostile
 * reply cannot turn parsing into a quadratic scan.
 * @param {string} text - candidate text.
 * @returns {object | null} the parsed object, or null.
 */
function firstJsonObject(text) {
  let attempts = 0
  for (let start = 0; start < text.length; start += 1) {
    if (text[start] !== '{') continue
    attempts += 1
    if (attempts > 64) break
    let depth = 0
    let inString = false
    let escaped = false
    for (let index = start; index < text.length; index += 1) {
      const char = text[index]
      if (inString) {
        if (escaped) escaped = false
        else if (char === '\\') escaped = true
        else if (char === '"') inString = false
        continue
      }
      if (char === '"') {
        inString = true
        continue
      }
      if (char === '{') depth += 1
      else if (char === '}') {
        depth -= 1
        if (depth === 0) {
          try {
            const parsed = JSON.parse(text.slice(start, index + 1))
            if (isRecord(parsed)) return parsed
          } catch {
            // Try the next opening brace.
          }
          break
        }
      }
    }
  }
  return null
}

/**
 * Read one model reply as one JSON object: a bare object, a fenced block, or
 * an object surrounded by prose. Anything that is not an object is refused.
 * @param {unknown} text - the raw model output.
 * @returns {{ ok: true, value: object } | { ok: false, error: string }} the object or a short reason.
 */
export function parseReloadOutput(text) {
  if (typeof text !== 'string' || text.trim() === '') return { ok: false, error: '模型没有返回内容' }
  const source = text.replace(/^\uFEFF/u, '')
  const candidates = []
  for (const match of source.matchAll(/```[^\n`]*\r?\n?([\s\S]*?)```/gu)) candidates.push(match[1])
  candidates.push(source)
  const seen = new Set()
  for (const candidate of candidates) {
    const trimmed = candidate.trim()
    if (trimmed === '' || seen.has(trimmed)) continue
    seen.add(trimmed)
    try {
      const parsed = JSON.parse(trimmed)
      if (isRecord(parsed)) return { ok: true, value: parsed }
    } catch {
      // Fall through to the balanced-object scan.
    }
    const extracted = firstJsonObject(trimmed)
    if (extracted !== null) return { ok: true, value: extracted }
  }
  return { ok: false, error: '模型输出不是有效的 JSON 对象' }
}

/**
 * Validate one parsed reply against the target address and the chapter source.
 *
 * `validateNoteCards` is the note contract's own validator: the address must be
 * in the chapter source, the block shape and limits are the same the note task
 * enforces. On top of it this reload's own rule: the reply is exactly one
 * `guide-card` for the requested address — never another card, never `qa`,
 * `figure`, `exercise`, `guide-gap` or a legacy derivation.
 * @param {object} value - the parsed reply.
 * @param {string} address - the target address.
 * @param {object | null} source - the chapter's `ChapterSource`.
 * @returns {{ ok: true, blocks: object[] } | { ok: false, message: string }} the validated blocks or why not.
 */
export function validateReloadReply(value, address, source) {
  if (!isRecord(value)) return { ok: false, message: '模型输出必须是一个 JSON 对象' }
  const written = trimOf(value.address)
  if (written !== '' && written !== address) {
    return { ok: false, message: `address 必须原样写成 ${address}，不能写其它地址` }
  }
  if (!Array.isArray(value.blocks)) return { ok: false, message: '输出缺少 blocks 数组' }
  if (value.blocks.length !== 1) return { ok: false, message: '只允许输出一个 guide-card 块' }
  const only = value.blocks[0]
  if (!isRecord(only) || only.type !== 'guide-card') {
    return { ok: false, message: '只允许输出一个 guide-card 块；不要输出其它块类型' }
  }
  const verdict = validateNoteCards([{ address, blocks: value.blocks }], source)
  if (verdict.ok !== true) return { ok: false, message: describeNoteCardErrors(verdict.errors) }
  if (!Array.isArray(verdict.cards) || verdict.cards.length !== 1 || verdict.cards[0].address !== address) {
    return { ok: false, message: `输出必须只包含地址 ${address} 的一张卡` }
  }
  const blocks = Array.isArray(verdict.cards[0].blocks) ? verdict.cards[0].blocks : []
  if (blocks.length !== 1 || blocks[0].type !== 'guide-card') {
    return { ok: false, message: '只允许输出一个 guide-card 块' }
  }
  return { ok: true, blocks }
}

/**
 * Put the validated replacement into the card's blocks.
 *
 * Only `guide-card` slots are touched: the first one takes the new block with
 * its **old id** and at its **old position** (so a hide tombstone keyed by that
 * id still applies), any further old `guide-card` is dropped (the card has one
 * guide now), and every other block keeps its exact object, order and id. The
 * new block carries `createdAt = now`; other provenance (`id`, `source`) is the
 * Host's, never the model's.
 * @param {unknown} oldBlocks - the target card's stored blocks.
 * @param {unknown} newBlocks - the validated blocks (one `guide-card`).
 * @param {number} now - the write time.
 * @returns {object[] | null} the new block list, or null when the card has no usable `guide-card` slot.
 */
export function mergeReloadedGuideBlocks(oldBlocks, newBlocks, now) {
  const incoming = (Array.isArray(newBlocks) ? newBlocks : []).filter(block => isRecord(block) && block.type === 'guide-card')
  if (incoming.length !== 1) return null
  const fresh = incoming[0]
  const stamp = Number.isFinite(now) && now > 0 ? Math.trunc(now) : Date.now()
  const list = Array.isArray(oldBlocks) ? oldBlocks : []
  let slot = -1
  for (let index = 0; index < list.length; index += 1) {
    const block = list[index]
    if (isRecord(block) && block.type === 'guide-card') {
      slot = index
      break
    }
  }
  if (slot < 0) return null
  const old = list[slot]
  const id = typeof old.id === 'string' ? old.id : ''
  if (!/^blk-[A-Za-z0-9-]{1,40}$/u.test(id)) return null
  const out = []
  for (let index = 0; index < list.length; index += 1) {
    const block = list[index]
    if (isRecord(block) && block.type === 'guide-card') {
      if (index === slot) out.push({ id, ...fresh, createdAt: stamp })
      continue
    }
    out.push(block)
  }
  return out
}

/* --------------------------------------------------------------- the call -- */

/**
 * The model route one reload runs on: the current default selection, plus the
 * `high` reasoning effort only when that model advertises it. A missing effort
 * leaves the model selection untouched, never fails the call; the deployment
 * default is never modified.
 * @param {object} services - the session services.
 * @returns {Promise<{ provider: string, model: string, reasoningEffort?: string } | null>} the selection, or null.
 */
async function reloadModelOf(services) {
  let candidate = null
  try {
    candidate = typeof services.agentOptions === 'function' ? services.agentOptions(null) : null
  } catch {
    return null
  }
  if (!isRecord(candidate)) return null
  const provider = typeof candidate.provider === 'string' ? candidate.provider : ''
  const model = typeof candidate.model === 'string' ? candidate.model : ''
  if (provider === '' || model === '') return null
  const llm = isRecord(services.llm) ? services.llm : null
  if (llm === null || typeof llm.resolveModelInfo !== 'function') return { provider, model }
  let info = null
  try {
    info = await llm.resolveModelInfo(provider, model)
  } catch {
    return { provider, model }
  }
  const efforts = isRecord(info) && isRecord(info.reasoning) && Array.isArray(info.reasoning.efforts)
    ? info.reasoning.efforts
    : []
  const hit = efforts.find(item => isRecord(item) && String(item.id ?? '').toLowerCase() === NOTE_RELOAD_REASONING_EFFORT)
  if (hit === undefined || typeof hit.id !== 'string' || hit.id === '') return { provider, model }
  return { provider, model, reasoningEffort: hit.id }
}

/**
 * One bounded call through `llm.stream`, with a wall-clock deadline and an
 * output-length ceiling. Transport failures and timeouts are reported, never
 * retried (only validation failures get the one retry).
 * @param {{ llm: object, model: { provider: string, model: string, reasoningEffort?: string }, prompt: string, timeoutMs: number }} input - the call.
 * @returns {Promise<{ ok: true, output: string } | { ok: false, status: number, code: string, message: string }>} the raw reply or the refusal.
 */
async function askReloadModel(input) {
  const timeoutMs = Number.isFinite(input.timeoutMs) && input.timeoutMs > 0
    ? Math.trunc(input.timeoutMs)
    : NOTE_RELOAD_TIMEOUT_MS
  const routingId = `session-note-reload-${randomUUID()}`
  let output = ''
  let timer = null
  const read = (async () => {
    for await (const chunk of input.llm.stream({
      provider: input.model.provider,
      model: input.model.model,
      messages: [{ role: 'user', content: [{ type: 'text', text: input.prompt }] }],
      temperature: 0.2,
      maxTokens: NOTE_RELOAD_MAX_TOKENS,
      ...(input.model.reasoningEffort === undefined ? {} : { reasoningEffort: input.model.reasoningEffort }),
      sessionId: routingId,
    })) {
      if (!isRecord(chunk)) continue
      if (chunk.type === 'text-delta' && typeof chunk.text === 'string') {
        output += chunk.text
        if (output.length > NOTE_RELOAD_OUTPUT_MAX_CHARS) {
          throw Object.assign(new Error('模型返回内容过长'), { code: 'too-long' })
        }
        continue
      }
      if (chunk.type !== 'finish') continue
      const reason = isRecord(chunk.reason) ? chunk.reason : {}
      const kind = String(reason.kind ?? '')
      if (kind === 'error' || kind === 'aborted') {
        const failure = isRecord(reason.failure) ? reason.failure : {}
        const message = typeof failure.message === 'string' && failure.message !== '' ? failure.message : '模型调用中断'
        throw Object.assign(new Error(message), { code: 'model-failed' })
      }
    }
  })()
  const deadline = new Promise((_, reject) => {
    // Deliberately not unref'd: a deadline that lets the event loop drain
    // would leave the awaited call unsettled in a short-lived process.
    timer = setTimeout(() => {
      reject(Object.assign(new Error('timeout'), { code: 'timeout' }))
    }, timeoutMs)
  })
  try {
    await Promise.race([read, deadline])
  } catch (error) {
    const code = error !== null && error !== undefined && typeof error === 'object' ? error.code : ''
    if (code === 'timeout') {
      return refusal(504, 'reload-timeout', `重载超时（${Math.round(timeoutMs / 1000)} 秒），原卡片未改动`)
    }
    if (code === 'too-long') return refusal(502, 'reload-failed', '模型返回内容过长，原卡片未改动')
    return refusal(502, 'reload-failed', `模型调用失败：${messageOf(error)}`)
  } finally {
    if (timer !== null) clearTimeout(timer)
  }
  if (output.trim() === '') return refusal(502, 'reload-failed', '模型没有返回内容，原卡片未改动')
  return { ok: true, output }
}

/**
 * Reload one card's guide content: the whole I/O half of the route.
 *
 * Failure paths before the final `writeNotebook` write nothing: no notebook,
 * no source record, no chapter sessions and no task log. The model is called at
 * most twice (one validation retry); transport errors and timeouts are not
 * retried. After the call the notebook is read again: the merge runs on that
 * fresh card, so a concurrent hidden block or inserted figure is preserved,
 * and the write is refused when the card's guide content changed meanwhile (a
 * newer reload or a manual edit) instead of overwriting it.
 * @param {{
 *   library: object, book: string, code: string, address: string,
 *   katexErrors?: string, services: object, timeoutMs?: number,
 * }} input - the target chapter/card and the session services.
 * @returns {Promise<{ ok: true, address: string, blockId: string, attempts: number } | { ok: false, status: number, code: string, message: string }>} the result or the refusal.
 */
export async function reloadNoteCard(input) {
  const record = isRecord(input) ? input : {}
  const { library, book, code, services } = record
  const address = trimOf(record.address)
  // Syntax first, on the bounded pattern the rest of the notebook uses; the
  // explicit length guard keeps a megabyte-long address out of the regex.
  if (address === '' || address.length > 200 || !isNoteAddress(address)) {
    return refusal(400, 'bad-address', '地址不合法')
  }
  if (!isRecord(services) || !isRecord(services.llm) || typeof services.llm.stream !== 'function') {
    return refusal(503, 'no-model', '模型服务尚未就绪，请稍后再试')
  }
  const prepared = await readNotePreviewSource({ library, book, code })
  if (prepared.ok !== true) return prepared
  const index = buildNoteIndex(prepared.source)
  const entry = index.byAddress.get(address)
  if (entry === undefined) return refusal(404, 'unknown-address', '这一章没有这个地址')
  const notebook = await readNotebook(library, book, code)
  const card = cardOf(notebook, address)
  if (card === null) return refusal(404, 'no-card', '这张卡还没有收入笔记')
  const guideBlocks = (Array.isArray(card.blocks) ? card.blocks : [])
    .filter(block => isRecord(block) && block.type === 'guide-card')
  if (guideBlocks.length === 0) return refusal(409, 'no-guide', '这张卡没有可重载的 guide-card 内容')
  const guideJson = JSON.stringify(reloadGuideSnapshot(card.blocks))
  if (Buffer.byteLength(guideJson, 'utf8') > NOTE_RELOAD_GUIDE_MAX_BYTES) {
    return refusal(413, 'too-large', '这张卡的 guide 内容太长，不适合单卡重载；请改用按节重新生成')
  }
  const sourceExcerpt = reloadSourceExcerpt(entry, prepared.chosen)
  const katexErrors = clipUtf8(trimOf(record.katexErrors), NOTE_RELOAD_KATEX_MAX_BYTES)
  const model = await reloadModelOf(services)
  if (model === null) return refusal(503, 'no-model', '没有可用的默认模型，先选一个模型再重载笔记')
  const example = entry.kind === 'example' || trimOf(entry.record?.kind) === 'ex'
  const prompt = reloadCardPrompt({
    address,
    title: String(entry.title ?? ''),
    page: entry.page,
    example,
    guideBlocks: card.blocks,
    sourceText: sourceExcerpt.text,
    sourceKind: sourceExcerpt.kind,
    sourceTruncated: sourceExcerpt.truncated,
    katexErrors,
  })
  if (Buffer.byteLength(prompt, 'utf8') > NOTE_RELOAD_PROMPT_MAX_BYTES) {
    return refusal(413, 'too-large', '这张卡的重载上下文超过上限，请先精简卡片内容再试')
  }
  let currentPrompt = prompt
  let lastProblem = ''
  for (let attempt = 1; attempt <= NOTE_RELOAD_MAX_ATTEMPTS; attempt += 1) {
    const reply = await askReloadModel({ llm: services.llm, model, prompt: currentPrompt, timeoutMs: record.timeoutMs })
    if (reply.ok !== true) return reply
    const parsed = parseReloadOutput(reply.output)
    const verdict = parsed.ok !== true
      ? { ok: false, message: parsed.error }
      : validateReloadReply(parsed.value, address, prepared.source)
    if (verdict.ok !== true) {
      lastProblem = verdict.message
      if (attempt < NOTE_RELOAD_MAX_ATTEMPTS) currentPrompt = reloadRetryPrompt(prompt, lastProblem)
      continue
    }
    const latest = await readNotebook(library, book, code)
    const latestCard = cardOf(latest, address)
    if (latestCard === null) return refusal(409, 'no-card', '这张卡在重载期间已被移出笔记，没有写入')
    if (JSON.stringify(reloadGuideSnapshot(latestCard.blocks)) !== guideJson) {
      return refusal(409, 'card-changed', '这张卡在重载期间已被改动，请再点一次重载')
    }
    const now = Date.now()
    const nextBlocks = mergeReloadedGuideBlocks(latestCard.blocks, verdict.blocks, now)
    if (nextBlocks === null) return refusal(409, 'no-guide', '这张卡没有可重载的 guide-card 内容')
    const nextCards = (Array.isArray(latest.cards) ? latest.cards : [])
      .map(item => (isRecord(item) && item.address === address ? { ...item, blocks: nextBlocks } : item))
    const next = { ...latest, updatedAt: now, cards: nextCards }
    const written = await writeNotebook(library, book, code, next)
    const stored = cardOf(written, address)
    const block = stored !== null && Array.isArray(stored.blocks)
      ? stored.blocks.find(item => isRecord(item) && item.type === 'guide-card')
      : undefined
    return { ok: true, address, blockId: isRecord(block) ? String(block.id ?? '') : '', attempts: attempt }
  }
  return refusal(422, 'bad-card', `模型两次输出都未通过校验：${lastProblem}`)
}
