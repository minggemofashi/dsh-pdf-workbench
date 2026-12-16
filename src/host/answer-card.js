/**
 * N7a: one answer card, generated on demand.
 *
 * A 答疑 answer may already end with the client's `pdfdesk-card` fence
 * (```pdfdesk-card + one `{ address, blocks }` JSON). The 「生成卡片」 button
 * posts that answer's text and its address here:
 *
 *   - a fence is present → parse and validate it locally (`source: 'fence'`,
 *     zero model tokens, no session at all);
 *   - no fence → one very short preset-free agent turn rewrites the answer as
 *     that same fence (`source: 'model'`, one short call, ~1.5k input tokens).
 *
 * Either way the card is only returned to the caller: this module writes no
 * notebook, no chapter `sessions.json`, no task record and no support log. The
 * client decides whether the card is worth absorbing; the existing notebook and
 * absorb routes remain the only writers.
 *
 * The fence is a protocol, not content. A missing fence is how the model path
 * starts; an unclosed one, broken JSON or a mismatched address is a 422 the
 * caller can show, never a reason to call a model.
 *
 * @module dsh-pdf-workbench/answer-card
 */
import { randomUUID } from 'node:crypto'

import { buildNoteIndex, NOTE_TITLE_LIMIT, validateNotePatch } from './note-cards.js'

/** The answer text one request may carry; longer is a client bug, not data. */
export const ANSWER_TEXT_MAX_BYTES = 20 * 1024

/** How much of the answer rides in the short prompt; the rest is omitted. */
export const ANSWER_PROMPT_TEXT_BYTES = 2 * 1024

/** The wall-clock deadline of one short model turn. */
export const ANSWER_CARD_TIMEOUT_MS = 45 * 1000

/**
 * An opening fence line: ```pdfdesk-card / ~~~pdfdesk-card.
 * `\x60` is the backtick, spelled out so this regex never reads as a stray
 * template literal to a naive source scanner (same trick as the client's
 * `features/chat/card.js`).
 */
const FENCE_OPEN = /^\s{0,3}(\x60{3,}|~{3,})\s*pdfdesk-card\s*$/iu

/** A trimmed string, or '' for anything else. */
function textOf(value) {
  return typeof value === 'string' ? value.trim() : ''
}

/** Whether a value is a plain object. */
function isRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

/** The message of a thrown value, or its string form. */
function messageOf(error) {
  if (error !== null && error !== undefined && typeof error === 'object'
    && typeof error.message === 'string' && error.message !== '') return error.message
  return String(error ?? '')
}

/**
 * One refusal the route can turn into `fail(status, code, message)`.
 * @param {number} status - HTTP status.
 * @param {string} code - stable machine code.
 * @param {string} message - human-readable message.
 * @returns {{ ok: false, status: number, code: string, message: string }} the refusal.
 */
function refusal(status, code, message) {
  return { ok: false, status, code, message }
}

/* ----------------------------------------------------------------- fence -- */

/**
 * Whether one line closes a fence opened with `marker` (the client's rule).
 * @param {string} line - one source line.
 * @param {string} marker - the opening run (``` or ~~~).
 * @returns {boolean} true for a closing fence.
 */
function isClosingFence(line, marker) {
  const text = String(line ?? '').trim()
  if (text === '') return false
  const char = marker[0]
  let run = 0
  while (run < text.length && text[run] === char) run += 1
  return run >= marker.length && text.slice(run).trim() === ''
}

/**
 * Read the first `pdfdesk-card` fence of one answer.
 *
 * An unclosed fence is reported (`found: true, closed: false`) instead of
 * parsed: a half-written answer has no usable card, and its JSON must never be
 * validated as if it were complete.
 * @param {unknown} source - the answer text.
 * @returns {{ found: boolean, closed: boolean, body: string }} the first fence.
 */
export function extractCardFence(source) {
  const text = String(source === null || source === undefined ? '' : source).replace(/\r\n?/gu, '\n')
  const lines = text.split('\n')
  for (let index = 0; index < lines.length; index += 1) {
    const open = FENCE_OPEN.exec(lines[index])
    if (open === null) continue
    const marker = open[1]
    const body = []
    for (let cursor = index + 1; cursor < lines.length; cursor += 1) {
      if (isClosingFence(lines[cursor], marker)) {
        return { found: true, closed: true, body: body.join('\n').trim() }
      }
      body.push(lines[cursor])
    }
    return { found: true, closed: false, body: body.join('\n').trim() }
  }
  return { found: false, closed: false, body: '' }
}

/**
 * The first few card-contract errors in one line, matching what the notebook
 * route reports. The errors this module sees all carry `line: 0` (a fence is
 * one card), so the line prefix of the task's account is not repeated here.
 * @param {unknown} errors - validation errors.
 * @returns {string} the description.
 */
function describeCardErrors(errors) {
  const list = Array.isArray(errors) ? errors : []
  const parts = list.slice(0, 3).map(error => (
    error !== null && error !== undefined && typeof error === 'object' && typeof error.message === 'string'
      ? error.message
      : '卡片不合法'
  ))
  return parts.length === 0 ? '卡片不合法' : parts.join('；')
}

/* -------------------------------------------------------------- address -- */

/**
 * The printed label a reference opens with, and the theorem `kind` the chapter
 * source stores it under (the same eight kinds `note-cards` labels).
 * @type {Map<string, string>}
 */
const NOTE_REFERENCE_KINDS = new Map([
  ['定理', 'thm'],
  ['引理', 'lem'],
  ['推论', 'cor'],
  ['命题', 'prop'],
  ['公理', 'ax'],
  ['定义', 'def'],
  ['例', 'ex'],
  ['习题', 'exr'],
])

/** One printed reference in prose: `定理 4.1.1`, `引理4.1.2`, `习题 1`. */
const NOTE_REFERENCE = /(定理|引理|推论|命题|公理|定义|例|习题)\s*([0-9]+(?:\.[0-9]+)*)/gu

/**
 * A printed number as the chapter source stores it: dots kept, full-width dots
 * and a trailing dot dropped.
 * @param {unknown} value - the printed number.
 * @returns {string} the comparable number.
 */
function referenceNumber(value) {
  return String(value === null || value === undefined ? '' : value)
    .replace(/[．]/gu, '.')
    .replace(/[.\s]+$/u, '')
}

/**
 * The theorem entries of one index that print exactly `kind number`.
 *
 * Several hits mean the chapter prints that number more than once (numbering
 * restarts per section: two `习题 1`); whether that can be told apart is the
 * caller's decision, which is why the page travels with every hit.
 * @param {{ byAddress: Map<string, { family: string, title: string, page: number, record: object }> }} index - the chapter index.
 * @param {string} kind - the theorem kind.
 * @param {string} number - the printed number.
 * @returns {{ address: string, label: string, page: number }[]} the matches, in chapter index order.
 */
function referenceEntries(index, kind, number) {
  const hits = []
  for (const [address, entry] of index.byAddress) {
    const theorem = entry.family === 'theorem' ? entry.record : null
    if (!isRecord(theorem) || theorem.kind !== kind) continue
    if (referenceNumber(theorem.number) !== number) continue
    hits.push({ address, label: textOf(entry.title), page: entry.page })
  }
  return hits
}

/** The one kind a run of printed examples carries in the chapter source. */
const EXAMPLE_KIND = 'ex'

/**
 * The words an answer uses when it means the examples a chapter opens with
 * (2026-12-14). They only ever license a 例: 「章首定理 1」 says nothing about
 * which theorem is meant, so a repeated theorem number stays ambiguous.
 */
const OPENING_QUALIFIER = /章首|本章开头|章开头|一开始|最前面|开头/u

/**
 * The one entry a printed reference resolves to, or null when it cannot be told.
 *
 * A number the chapter prints more than once is normally refused: the reader
 * gets `no-address` and opens the item first. The one exception is an example
 * whose answer says it means the examples the chapter opens with (章首,
 * 本章开头, 开头…): a book prints those examples again in a later section, and
 * that qualifier is what tells the two printings apart, so the earliest page
 * wins. A tie on one page keeps the entry that comes first in chapter index
 * order, because the hits arrive in that order and only a strictly earlier page
 * replaces the current pick. Every other kind, an example without a page, and
 * an example whose answer names no such opening stay unknown instead of guessed.
 * @param {{ address: string, label: string, page: number }[]} hits - the matches, in chapter index order.
 * @param {string} kind - the theorem kind.
 * @param {boolean} openingExamples - whether the answer text says 章首/开头.
 * @returns {{ address: string, label: string, page: number } | null} the one hit, or null.
 */
function referenceHit(hits, kind, openingExamples) {
  if (hits.length === 1) return hits[0]
  if (hits.length === 0 || kind !== EXAMPLE_KIND || openingExamples !== true) return null
  let first = null
  for (const hit of hits) {
    if (!(Number(hit.page) > 0)) return null
    if (first === null || Number(hit.page) < Number(first.page)) first = hit
  }
  return first
}

/**
 * The numeric components of one printed number (5.1 gives 5 and 1), or an empty
 * list when a component is not a plain integer: a decorated number such as 1'
 * is never part of a run, so it keeps the older refusal.
 * @param {string} number - the comparable number.
 * @returns {string[]} the components.
 */
function referenceParts(number) {
  if (number === '') return []
  const parts = number.split('.')
  for (const part of parts) {
    if (!/^[0-9]+$/u.test(part)) return []
  }
  return parts
}

/**
 * The first example of one run of consecutive printed examples, or null.
 *
 * A reader who asks about 「例 1–5」 gets one answer that covers the whole run,
 * and that answer hangs on the first example of the run (the smallest printed
 * number): the note page then lists the group after that example's card. The
 * narrowing only answers when all three hold:
 *
 *   - every hit is an example (source kind ex), never a mix of kinds;
 *   - the numbers agree on every component but the last, and those last
 *     components are consecutive (1,2,3,4,5 or 5.1,5.2,5.3);
 *   - no other example of the chapter sits between the hits.
 *
 * A skipped number (例 1 and 例 3), a broken run in the index order or any
 * other kind is null, so the caller still reports ambiguous instead of guessing.
 * @param {Map<string, { kind: string, number: string, label: string }>} found - the hits by address.
 * @param {{ byAddress: Map<string, object> }} index - the chapter index.
 * @returns {{ address: string, label: string } | null} the first example of the run, or null.
 */
function consecutiveExampleRun(found, index) {
  if (found.size < 2) return null
  let depth = 0
  let head = ''
  const tails = []
  for (const entry of found.values()) {
    if (entry.kind !== EXAMPLE_KIND) return null
    const parts = referenceParts(entry.number)
    if (parts.length === 0) return null
    if (tails.length === 0) {
      depth = parts.length
      head = parts.slice(0, -1).join('.')
    } else if (parts.length !== depth || parts.slice(0, -1).join('.') !== head) {
      return null
    }
    tails.push(Number(parts[depth - 1]))
  }
  tails.sort((left, right) => left - right)
  if (tails[tails.length - 1] - tails[0] + 1 !== tails.length) return null
  // No other example between them: the run is one unbroken stretch of the chapter.
  const slots = new Map()
  for (const [address, entry] of index.byAddress) {
    const theorem = entry.family === 'theorem' ? entry.record : null
    if (!isRecord(theorem) || theorem.kind !== EXAMPLE_KIND) continue
    slots.set(address, slots.size)
  }
  const placed = []
  for (const address of found.keys()) {
    const slot = slots.get(address)
    if (slot === undefined) return null
    placed.push(slot)
  }
  placed.sort((left, right) => left - right)
  if (placed[placed.length - 1] - placed[0] + 1 !== placed.length) return null
  let first = null
  for (const [address, entry] of found) {
    const tail = Number(referenceParts(entry.number)[depth - 1])
    if (first === null || tail < first.tail) first = { address, label: entry.label, tail }
  }
  return first === null ? null : { address: first.address, label: first.label }
}

/**
 * One field's references resolved to one address.
 *
 * `none` means the field names no numbered item, `ok` means every reference
 * lands on the same entry, and `ambiguous` means an unknown reference or a
 * number the chapter prints more than once outside the example exception (or
 * two different entries in one field) — the one outcome that must never be
 * turned into an address.
 *
 * One narrower outcome is `ok` too: a field that names a whole run of
 * consecutive examples (例 1, 例 2, 例 3, or 例 5.1 与 例 5.2) resolves to the
 * first example of that run, because one answer about the run belongs to the
 * first of the examples it covers. A repeated example number is first narrowed
 * to its earliest printing when the answer says it means the chapter's opening
 * examples ({@link referenceHit}), so the run can be formed from one entry per
 * number. Every other multi-address field stays ambiguous exactly as before.
 * @param {unknown} value - the text to scan.
 * @param {{ byAddress: Map<string, object> }} index - the chapter index.
 * @param {boolean} openingExamples - whether the answer says 章首/开头.
 * @returns {{ status: 'none' | 'ok' | 'ambiguous', address: string, label: string }} the result.
 */
function resolveReferences(value, index, openingExamples) {
  const field = textOf(value)
  if (field === '') return { status: 'none', address: '', label: '' }
  const found = new Map()
  for (const match of field.matchAll(NOTE_REFERENCE)) {
    const kind = NOTE_REFERENCE_KINDS.get(match[1])
    if (kind === undefined) continue
    const number = referenceNumber(match[2])
    const hit = referenceHit(referenceEntries(index, kind, number), kind, openingExamples)
    if (hit === null) return { status: 'ambiguous', address: '', label: '' }
    found.set(hit.address, { kind, number, label: hit.label })
  }
  if (found.size === 0) return { status: 'none', address: '', label: '' }
  if (found.size > 1) {
    const run = consecutiveExampleRun(found, index)
    if (run === null) return { status: 'ambiguous', address: '', label: '' }
    return { status: 'ok', address: run.address, label: run.label }
  }
  const [address, entry] = found.entries().next().value
  return { status: 'ok', address, label: entry.label }
}

/**
 * The `position` of the first qa block in an answer's fence, or ''.
 * @param {unknown} source - the answer text.
 * @returns {string} the position.
 */
function fencePositionOf(source) {
  const fence = extractCardFence(source)
  if (fence.found !== true || fence.closed !== true) return ''
  let value = null
  try {
    value = JSON.parse(fence.body)
  } catch {
    return ''
  }
  if (!isRecord(value) || !Array.isArray(value.blocks)) return ''
  for (const block of value.blocks) {
    if (!isRecord(block) || block.type !== 'qa' || !isRecord(block.fields)) continue
    return textOf(block.fields.position)
  }
  return ''
}

/**
 * Map one card's own words back to a chapter address.
 *
 * The model often writes an empty `address` because nothing in the turn says
 * which printed item was asked about, while the card's `position` (or the
 * answer prose) still names it — `定理 4.1.1`, `引理 4.1.2`. The chapter source
 * already knows the address that print maps to, so the Host can resolve it
 * instead of failing. A reference that is unknown, or that the chapter prints
 * more than once (`习题 1` in §2.1 and again in §2.3), is never guessed: the
 * caller reports `no-address` and the reader opens the item first. Two cases
 * still resolve: a whole run of consecutive examples (「例 1」to「例 5」) hangs
 * on its first example, and an answer that says it means the examples the
 * chapter opens with (章首, 本章开头, 开头…) reads a repeated 例 as its
 * earliest printing. A repeated theorem number is never narrowed.
 * @param {{ text?: unknown, position?: unknown, source?: object | null }} input - the answer, an explicit position and the chapter source.
 * @returns {{ address: string, label: string }} the address ('' when none) and its printed label.
 */
export function resolveNoteAddress(input) {
  const record = isRecord(input) ? input : {}
  const index = buildNoteIndex(record.source)
  const position = textOf(record.position) !== '' ? record.position : fencePositionOf(record.text)
  const openingExamples = OPENING_QUALIFIER.test(`${textOf(position)}\n${textOf(record.text)}`)
  for (const field of [position, record.text]) {
    const resolved = resolveReferences(field, index, openingExamples)
    if (resolved.status === 'ok') return { address: resolved.address, label: resolved.label }
    if (resolved.status === 'ambiguous') return { address: '', label: '' }
  }
  return { address: '', label: '' }
}

/* ------------------------------------------------------------- validation -- */

/**
 * The notebook-shaped card one fence body describes, or the contract error.
 *
 * The request address is the only allowed spelling: a card written for another
 * address is refused instead of being placed somewhere the caller did not ask
 * for (`address-mismatch`). An empty written address is the one exception: it
 * is what the model writes when it could not tell the address, and the Host
 * has just resolved it ({@link resolveNoteAddress}), so the request address
 * fills it in. The blocks go through N3's `validateNotePatch`, so
 * the same caps and block shapes the notebook route accepts apply here; `qa` is
 * allowed because this is an answer card. The Host fills `id`/`kind`/`title`/
 * `page` from the chapter source, exactly like a card read back from a
 * notebook.
 * @param {string} body - the fence body.
 * @param {string} address - the requested card address.
 * @param {object | null} source - the chapter's `ChapterSource`.
 * @returns {{ ok: true, card: object } | { ok: false, code: string, message: string }} the card or the refusal.
 */
function cardFromFenceBody(body, address, source) {
  let value = null
  try {
    value = JSON.parse(body)
  } catch {
    return { ok: false, code: 'bad-card', message: '卡片围栏里的 JSON 不合法' }
  }
  if (!isRecord(value)) return { ok: false, code: 'bad-card', message: '卡片围栏必须是一个 JSON 对象' }
  const written = textOf(value.address)
  if (written !== '' && written !== address) {
    return {
      ok: false,
      code: 'address-mismatch',
      message: `卡片地址（${written}）与请求地址（${address}）不一致`,
    }
  }
  const patch = validateNotePatch({ address, blocks: value.blocks }, source)
  if (patch.ok !== true) return { ok: false, code: 'bad-card', message: describeCardErrors(patch.errors) }
  const meta = buildNoteIndex(source).byAddress.get(address)
  if (meta === undefined || meta === null) {
    return { ok: false, code: 'bad-card', message: '这个地址不在本章 source 里' }
  }
  const card = { id: `card-${address}`, address, kind: meta.kind }
  const title = textOf(meta.title).slice(0, NOTE_TITLE_LIMIT)
  if (title !== '') card.title = title
  if (Number(meta.page) > 0) card.page = Math.round(Number(meta.page))
  card.blocks = patch.blocks
  return { ok: true, card }
}

/**
 * Validate one answer's fence as a card at `address`.
 *
 * `no-fence` is distinct from the failures: the route uses it to start the one
 * short model call, while every other code is a 422 the caller reports.
 * @param {{ text: unknown, address: string, source: object | null }} input - the answer, the address and the chapter source.
 * @returns {{ ok: true, card: object } | { ok: false, status: number, code: string, message: string }} the card or the refusal.
 */
export function answerCardFromFence(input) {
  const fence = extractCardFence(input.text)
  if (fence.found !== true) {
    return { ok: false, status: 422, code: 'no-fence', message: '回答里没有 pdfdesk-card 围栏' }
  }
  if (fence.closed !== true) {
    return { ok: false, status: 422, code: 'bad-card', message: '回答里的 pdfdesk-card 围栏没有闭合' }
  }
  const result = cardFromFenceBody(fence.body, input.address, input.source)
  if (result.ok === true) return result
  return { ok: false, status: 422, code: result.code, message: result.message }
}

/* ------------------------------------------------------------------ model -- */

/**
 * The longest prefix of `text` whose UTF-8 size fits in `limit` bytes.
 * Iteration is by code point, so a surrogate pair is never split.
 * @param {string} text - the text.
 * @param {number} limit - the byte ceiling.
 * @returns {string} the clipped text.
 */
function clipUtf8(text, limit) {
  if (Buffer.byteLength(text, 'utf8') <= limit) return text
  let out = ''
  let size = 0
  for (const char of text) {
    const bytes = Buffer.byteLength(char, 'utf8')
    if (size + bytes > limit) break
    out += char
    size += bytes
  }
  return out
}

/**
 * The one-turn prompt that turns an answer into the card fence.
 *
 * It carries only what the model needs: the address, the four `qa` fields and
 * the answer itself (at most 2 KB). No chapter text, no notebook and no
 * history — cost is one short call, not a task.
 * @param {{ address: string, text: string }} input - the card address and the answer.
 * @returns {{ prompt: string, truncated: boolean }} the prompt and whether the answer was clipped.
 */
export function answerCardPrompt(input) {
  const raw = typeof input.text === 'string' ? input.text : ''
  const text = clipUtf8(raw, ANSWER_PROMPT_TEXT_BYTES)
  const lines = [
    '把这条答疑整理成一张笔记卡：短、抓重点，不转述全文。只输出一个 Markdown 围栏，不要解释、不写文件。',
    '围栏的 info string 必须是 pdfdesk-card，里面只有一个 JSON 对象：',
    '\x60\x60\x60pdfdesk-card',
    '{"address":"<地址>","blocks":[{"type":"qa","fields":{"question":"例子有什么用？","stuck":"不明确这些例子的作用","answer":"例子是渐近展开的简单示范，是为后文做准备，本身没有额外结论。"}}]}',
    '\x60\x60\x60',
    '要求：address 原样照抄下面给定的地址；只用一个 qa 块；fields 只用 question / stuck / answer，不要 position / check。',
    'question：一句疑问句，≤20 字，以「？」结尾，不写「问题：」前缀（页面会加）。',
    'stuck：一句话说明问题在哪，≤30 字，不要写检验题。',
    'answer：一句话提炼最关键的东西，≤80 字；保留具体对象、公式或结论，不写步骤、不写检验题、不写「示范了…三步」这类空话。',
    'fields 里的公式和字母也用 $…$ 包住。',
    '整卡不超过 130 字；卡片只做总结，展开的内容留在答疑里；不写 id / kind / title / page。',
    '',
    `地址：${input.address}`,
    '回答全文（可能已截断）：',
    text,
  ]
  return { prompt: lines.join('\n'), truncated: text.length < raw.length }
}

/**
 * The provider/model one short turn runs on, reduced to the two fields DSH
 * needs, or null when the deployment has no selection.
 * @param {object} services - the session services.
 * @returns {{ provider: string, model: string } | null} the creation options.
 */
function modelOf(services) {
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
  return { provider, model }
}

/** The text blocks of one assistant settlement's message. */
function messageTextOf(event) {
  const data = isRecord(event.data) ? event.data : {}
  const message = isRecord(data.message) ? data.message : isRecord(event.message) ? event.message : {}
  const content = Array.isArray(message.content)
    ? message.content
    : Array.isArray(event.content) ? event.content : []
  return content
    .filter(block => isRecord(block) && block.type === 'text' && typeof block.text === 'string')
    .map(block => block.text)
    .join('\n')
}

/** The text carried by one settlement's compact `stream`, when the message has none. */
function streamTextOf(event) {
  const data = isRecord(event.data) ? event.data : {}
  const stream = Array.isArray(data.stream) ? data.stream : Array.isArray(event.stream) ? event.stream : []
  let text = ''
  for (const record of stream) {
    if (!isRecord(record)) continue
    if (record.type === 'text-chunks' && Array.isArray(record.texts)) {
      text += record.texts.filter(part => typeof part === 'string').join('')
      continue
    }
    if (record.type === 'chunk' && isRecord(record.chunk)
      && record.chunk.type === 'text-delta' && typeof record.chunk.text === 'string') {
      text += record.chunk.text
    }
  }
  return text
}

/**
 * The answer of one settled turn: the last non-empty assistant text anywhere in
 * the log.
 *
 * A short card turn has one step, so "the last text" is the answer. The scan
 * continues to earlier settlements on purpose: a tool-call-only last step must
 * not hide its JSON (the same fallback `note-task` uses).
 * @param {object[]} events - the session log events.
 * @returns {string} the answer, trimmed.
 */
function answerTextOf(events) {
  let text = ''
  for (const event of Array.isArray(events) ? events : []) {
    if (!isRecord(event) || (event.type !== 'assistant/message' && event.type !== 'assistant/attempt')) continue
    const message = messageTextOf(event)
    const body = message.trim() !== '' ? message : streamTextOf(event)
    if (body.trim() !== '') text = body
  }
  return text.trim()
}

/** Read one session's durable log (empty when unreadable). */
async function readSessionEvents(query, sessionId) {
  const snapshot = await query.readSession(sessionId)
  if (!isRecord(snapshot) || !Array.isArray(snapshot.events)) return []
  return snapshot.events
}

/**
 * Run one promise against a wall-clock deadline.
 * @template T
 * @param {Promise<T>} promise - the work.
 * @param {number} milliseconds - the deadline.
 * @param {() => void} onTimeout - called once when the deadline passes.
 * @param {string} message - the failure message.
 * @returns {Promise<T>} the work's value.
 */
function withTimeout(promise, milliseconds, onTimeout, message) {
  let timer = null
  const deadline = new Promise((resolve, reject) => {
    timer = setTimeout(() => {
      try {
        onTimeout()
      } catch {
        // Cancelling is best-effort; the call is still reported as timed out.
      }
      reject(Object.assign(new Error(message), { code: 'timeout' }))
    }, milliseconds)
  })
  return Promise.race([promise, deadline]).finally(() => {
    if (timer !== null) clearTimeout(timer)
  })
}

/**
 * Archive one short session so it never appears as a chat conversation.
 * @param {object | undefined} workspace - `workspaceRegistry`.
 * @param {string} sessionId - the session.
 * @returns {Promise<boolean>} whether the archive landed.
 */
async function archiveSession(workspace, sessionId) {
  if (sessionId === '') return false
  if (workspace === undefined || workspace === null || typeof workspace.archiveSession !== 'function') return false
  try {
    await workspace.archiveSession(sessionId, { stopActivity: true })
    return true
  } catch {
    return false
  }
}

/**
 * Give the agent handle back. Disposing is best-effort cleanup: the caller
 * already has its answer (or its refusal).
 * @param {object | null} handle - whatever `agents.create` returned.
 * @returns {Promise<void>} resolves once disposal was attempted.
 */
async function disposeHandle(handle) {
  if (handle === null || handle === undefined || typeof handle.dispose !== 'function') return
  try {
    await handle.dispose()
  } catch {
    // Already gone.
  }
}

/**
 * One short, history-free model turn: the answer in, the `pdfdesk-card` fence
 * out.
 *
 * The session is created preset-free (`meta.isSeeded: false`, no
 * `meta.agentPreset`, no `setup`) so it has no tools and no chapter context,
 * and the model selection travels as creation options only. The session id is
 * generated here, archived and disposed in `finally` on every exit — success,
 * timeout, a bad answer or a transport failure — and is never written to the
 * chapter's `sessions.json`.
 * @param {{ services: object, cwd?: string, address: string, text: string, timeoutMs?: number }} input - services, the working directory, the address and the answer.
 * @returns {Promise<{ ok: true, output: string } | { ok: false, status: number, code: string, message: string }>} the raw model answer or the refusal.
 */
export async function generateAnswerCard(input) {
  const services = input.services
  if (!isRecord(services)) return refusal(503, 'session-unavailable', '会话服务尚未就绪，请稍后再试')
  const model = modelOf(services)
  if (model === null) return refusal(503, 'no-model', '没有可用的默认模型，先选一个模型再生成卡片')
  const agents = isRecord(services.agents) ? services.agents : null
  if (agents === null || typeof agents.create !== 'function') {
    return refusal(503, 'session-unavailable', '会话服务尚未就绪，请稍后再试')
  }
  const query = isRecord(services.query) ? services.query : null
  if (query === null || typeof query.readSession !== 'function') {
    return refusal(503, 'session-unavailable', '会话服务尚未就绪，请稍后再试')
  }
  const requested = Number(input.timeoutMs)
  const timeoutMs = Number.isFinite(requested) && requested > 0 ? requested : ANSWER_CARD_TIMEOUT_MS
  const sessionId = `session-${randomUUID()}`
  const { prompt } = answerCardPrompt({ address: input.address, text: input.text })
  let handle = null
  try {
    handle = await agents.create({
      sessionId,
      meta: {
        ...(typeof input.cwd === 'string' && input.cwd !== '' ? { cwd: input.cwd } : {}),
        isSeeded: false,
      },
      agentOptions: model,
    })
    const agent = handle !== null && handle !== undefined && handle.agent !== undefined ? handle.agent : handle
    if (agent === null || agent === undefined
      || typeof agent.followup !== 'function' || typeof agent.whenIdle !== 'function') {
      return refusal(502, 'card-model-failed', '短卡片会话缺少 followup/whenIdle')
    }
    agent.followup(prompt)
    await withTimeout(
      agent.whenIdle(),
      timeoutMs,
      () => {
        if (typeof agent.cancel === 'function') agent.cancel({ kind: 'user' })
      },
      `卡片生成超时（${Math.round(timeoutMs / 1000)} 秒），请重试`,
    )
    const events = await readSessionEvents(query, sessionId)
    const output = answerTextOf(events)
    if (output === '') return refusal(502, 'card-model-failed', '模型没有输出卡片')
    return { ok: true, output }
  } catch (error) {
    return refusal(502, 'card-model-failed', messageOf(error))
  } finally {
    await archiveSession(services.workspace, sessionId)
    await disposeHandle(handle)
  }
}
