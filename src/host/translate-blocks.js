/**
 * Translate one page block by block in a single vision request.
 *
 * The model gets the page image once plus the block list, and returns a JSON
 * object mapping block id to translated Markdown. Cost stays close to the
 * whole-page call; only missing or invalid blocks are retried.
 *
 * The caller owns the transport: it stores the page image and passes the same
 * `chat` function `translate.js` uses, so both paths always call one model.
 * @module dsh-pdf-workbench/translate-blocks
 */

function promptFor(target, blocks, reference, ocrSource = false) {
  const language = target === 'zh' ? 'Simplified Chinese' : 'English'
  const list = blocks.map(block => ocrSource && typeof block.kind === 'string'
    ? `[${block.kind}] ${block.id}: ${block.text}`
    : `${block.id}: ${block.text}`).join('\n')
  const lines = [
    'You are a mathematics textbook translator.',
    `Translate each block below into ${language}.`,
    'Keep every mathematical formula as LaTeX ($...$ inline, $$...$$ display).',
    'Do not translate variable names or theorem numbers.',
    // The overlay places one translated block back on one original block, so a
    // merged or split answer silently shifts every box on the page.
    'Translate each block independently: never merge two blocks and never split one block into two entries.',
    'Every block id must appear exactly once; keep the original text (or an empty string) for a block with nothing to translate. Never omit an id, even when the block is only a formula, a number or a page number.',
    'Reply with a JSON object only: block id -> translated Markdown string. No code fence, no commentary, no other keys.',
    'Example shape: {"<block id>": "<translated Markdown>"}',
    '',
    'BLOCKS:',
    list,
  ]
  if (ocrSource) {
    // OCR-primary path: the text blocks are the authoritative transcription;
    // the image stays attached as visual evidence for ambiguous symbols.
    lines.splice(2, 0,
      'The block texts below are a layout-aware OCR transcription of the attached page image.',
      'Translate the natural language in each OCR block. Use the page image to verify ambiguous symbols, formulas and layout; do not invent content that is not in the block.',
      'Inline LaTeX delivered as \\(...\\), \\[...\\], $...$ or $$...$$ must stay LaTeX; do not translate variable names or theorem numbers.',
      'A block marked [formula] is an equation, not prose: do not translate or rephrase it; return its LaTeX. If its OCR LaTeX has a clear TeX syntax error (for example a double superscript), make only the minimal correction needed so it compiles without changing the mathematics.',
    )
  }
  const ocr = typeof reference === 'string' ? reference.trim() : ''
  if (ocr !== '') {
    // 2026-12-15: scanned chapters already have a paid OCR transcription, while
    // their PDF text layer is full of private-use glyphs. The reference is
    // extra evidence for the same blocks — the block ids, the JSON contract
    // and the page image all stay exactly the same, so nothing downstream
    // (bbox mapping / overlay) changes.
    lines.push(
      '',
      'OCR REFERENCE — a separate OCR transcription of this same page (Markdown, formulas already in LaTeX). Use it only to correct the wording and mathematics of the blocks above: where a block\'s text and this transcription disagree, translate the transcription\'s wording and formula for that block. The block ids above are still the only ids to return: never add, drop, merge or split blocks because of this reference, and never translate the reference itself as an extra block.',
      '',
      ocr,
    )
  }
  return lines.join('\n')
}

/**
 * Models sometimes put raw LaTeX into JSON strings (`\(x\)`, `\pi`) instead
 * of JSON-escaped backslashes. A single backslash is not a JSON escape, but
 * doubling only the invalid escapes preserves the LaTeX text exactly while
 * keeping valid JSON escapes (`\\`, `\"`, `\n`, `\uXXXX`) untouched.
 * @param {string} text - one JSON object text.
 * @returns {string} repaired text, or the same text when nothing needed changing.
 */
function repairJsonStringEscapes(text) {
  let out = ''
  let inString = false
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index]
    if (!inString) {
      out += char
      if (char === '"') inString = true
      continue
    }
    if (char === '"') {
      inString = false
      out += char
      continue
    }
    if (char !== '\\') {
      out += char
      continue
    }
    const next = text[index + 1]
    if (next === undefined) {
      out += '\\\\'
      continue
    }
    if ('"\\/bfnrt'.includes(next)) {
      out += char + next
      index += 1
      continue
    }
    if (next === 'u' && /^[0-9a-fA-F]{4}$/u.test(text.slice(index + 2, index + 6))) {
      out += text.slice(index, index + 6)
      index += 5
      continue
    }
    out += `\\\\${next}`
    index += 1
  }
  return out
}

function parseJson(content) {
  const trimmed = content.trim().replace(/^```(?:json)?/i, '').replace(/```$/, '').trim()
  // Take the first *balanced* object, not the first `{` .. last `}` pair: model
  // prose after the JSON (or a stray brace in a formula) used to make the slice
  // invalid, which silently sent the whole chapter down the whole-page path.
  const start = trimmed.indexOf('{')
  if (start < 0) throw new Error('模型没有返回 JSON')
  let depth = 0
  let inString = false
  let escaped = false
  for (let index = start; index < trimmed.length; index += 1) {
    const char = trimmed[index]
    if (inString) {
      if (escaped) escaped = false
      else if (char === '\\') escaped = true
      else if (char === '"') inString = false
      continue
    }
    if (char === '"') inString = true
    else if (char === '{') depth += 1
    else if (char === '}') {
      depth -= 1
    if (depth === 0) {
      const raw = trimmed.slice(start, index + 1)
      try {
        return JSON.parse(raw)
      } catch {
        return JSON.parse(repairJsonStringEscapes(raw))
      }
    }
    }
  }
  throw new Error('模型返回的 JSON 不完整')
}

/**
 * Some answers wrap the mapping in another object (`{"blocks": {...}}`) or send
 * a list of `{id, md}` rows. Unwrap those before matching block ids.
 * @param {object} parsed - the parsed model answer.
 * @returns {object} a plain id -> markdown mapping.
 */
function unwrap(parsed) {
  if (parsed === null || typeof parsed !== 'object') return {}
  if (Array.isArray(parsed)) {
    const mapped = {}
    for (const row of parsed) {
      if (row !== null && typeof row === 'object' && typeof row.id === 'string') {
        mapped[row.id] = typeof row.md === 'string' ? row.md : row.text
      }
    }
    return mapped
  }
  for (const key of ['blocks', 'translations', 'result', 'data', 'mapping']) {
    const nested = parsed[key]
    if (nested !== null && typeof nested === 'object') return unwrap(nested)
  }
  return parsed
}

/**
 * @param {{ chat: Function, image: object, blocks: object[], target: 'zh'|'en', reference?: string, ocrSource?: boolean, signal?: AbortSignal, onUsage?: Function }} options - the Host channel, the stored page image, the block list, the optional per-page OCR reference text, and whether the blocks themselves are OCR-primary.
 * @returns {Promise<object[]>} blocks with `md` filled in.
 */
export async function translatePageBlocks(options) {
  if (typeof options.chat !== 'function') {
    throw new Error('翻译通道不可用：请在 设置 → AI 模型 选择翻译模型')
  }
  /**
   * One request for one list of blocks.
   * @param {object[]} list - the blocks to translate.
   * @returns {Promise<object>} the parsed id → Markdown mapping.
   */
  const ask = async list => {
    const content = await options.chat({
      prompt: promptFor(options.target, list, options.ocrSource === true ? '' : options.reference, options.ocrSource === true),
      image: options.image,
      signal: options.signal,
      onUsage: options.onUsage,
    })
    if (typeof content !== 'string' || content.trim() === '') throw new Error('模型返回了空内容')
    return unwrap(parseJson(content))
  }

  const blocks = options.blocks
  let mapping = await ask(blocks)
  const ids = new Set(blocks.map(block => block.id))
  const matched = () => Object.keys(mapping).filter(key => ids.has(key) && typeof mapping[key] === 'string')
  if (matched().length === 0) {
    // An answer that names no block id is a format failure, not a partial page:
    // retry the same list once, then give up so the job falls back to whole-page.
    mapping = await ask(blocks)
    if (matched().length === 0) throw new Error('模型没有按块返回（键名与块 id 不匹配）')
  }
  // Retry only the blocks this answer skipped. One extra image request beats a
  // silent hole in the overlay, which used to look like a successful page.
  const missing = blocks.filter(block => typeof mapping[block.id] !== 'string')
  if (missing.length > 0) {
    try {
      const retried = await ask(missing)
      for (const block of missing) {
        if (typeof retried[block.id] === 'string') mapping[block.id] = retried[block.id]
      }
    } catch {
      // Keep the first answer; the caller marks whatever stayed empty.
    }
  }
  return blocks.map(block => ({
    ...block,
    md: typeof mapping[block.id] === 'string' ? mapping[block.id] : '',
    missing: typeof mapping[block.id] !== 'string',
  }))
}
