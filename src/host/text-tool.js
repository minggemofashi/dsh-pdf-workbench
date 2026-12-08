/**
 * `pdf_text` and `pdf_find`: the chapter's text layer, for the questions that
 * are about wording rather than layout.
 *
 * `pdf_page` answers "show me this page"; a reader conversation still needs to
 * find where a definition is, quote a theorem's exact statement, or check a
 * page number the book itself prints. Doing that by rendering pages costs a
 * round trip per page, and asking the model to run Python reads the whole PDF
 * again. This tool reads the same `text.md` the shared prefix already uses:
 * extracted once per chapter, cached beside the library, deleted for free.
 *
 * A scanned chapter has no text layer at all. The error says so and points at
 * `pdf_page` instead of letting the model search an empty string and conclude
 * the chapter is empty.
 *
 * @module dsh-pdf-workbench/text-tool
 */
import { stat } from 'node:fs/promises'
import { join } from 'node:path'

import { prepareChapterText, readChapterText } from './chapter-text.js'
import { loadOcr } from './ocr.js'
import { createChapterLocator } from './page-tool.js'
import { pagesSchema, readPages } from './page-spec.js'
import { getReaderPage } from './reader-page.js'

/** The registered tool names. */
export const TEXT_TOOL_NAME = 'pdf_text'
export const FIND_TOOL_NAME = 'pdf_find'

/** One `pdf_text` call may return this many pages. */
export const MAX_TEXT_PAGES = 8

/** More than this in one call and the answer drowns the question. */
export const MAX_TEXT_CHARS = 12000

/** `pdf_find` returns at most this many hits, five by default. */
export const MAX_FIND_HITS = 10
export const DEFAULT_FIND_HITS = 5

/** A query longer than this is a paragraph, not a search. */
export const MAX_QUERY_CHARS = 80

/** Characters of context on each side of a hit. */
const SNIPPET_RADIUS = 60

/** What a scanned chapter gets instead of an empty result. */
export const NO_TEXT_MESSAGE = '这一章没有文字层（扫描件），请改用 pdf_page 看页；不要用 read / pwsh 打开 PDF 逐页读。'

/**
 * A scanned chapter stays scanned: remembering the verdict stops `pdf_text` and
 * `pdf_find` from each running the whole extraction again.
 */
const NO_TEXT_TTL_MS = 10 * 60 * 1000

/**
 * @param {unknown} value - the model's `pages` argument.
 * @returns {number[]} valid pages, deduplicated, ascending, capped.
 */
export function normalizePages(value) {
  return readPages(value, MAX_TEXT_PAGES)
}

/**
 * @param {unknown} value - the model's `limit` argument.
 * @returns {number} a hit count between 1 and `MAX_FIND_HITS`.
 */
export function normalizeLimit(value) {
  const limit = Math.round(Number(value))
  if (!Number.isFinite(limit) || limit <= 0) return DEFAULT_FIND_HITS
  return Math.min(limit, MAX_FIND_HITS)
}

/**
 * Split `text.md` back into pages.
 *
 * `formatChapterText` writes `## 第 N 页` before each page, which is what lets
 * a hit report a page number the reader can jump to.
 * @param {string} markdown - the cached chapter text.
 * @returns {Map<number, string>} page number → text (empty pages omitted).
 */
export function parsePageText(markdown) {
  const pages = new Map()
  if (typeof markdown !== 'string' || markdown === '') return pages
  let page = 0
  let buffer = []
  const flush = () => {
    if (page > 0) {
      const body = buffer.join('\n').trim()
      if (body !== '') pages.set(page, body)
    }
  }
  for (const line of markdown.split(/\r?\n/u)) {
    const heading = /^## 第 (\d+) 页\s*$/u.exec(line)
    if (heading !== null) {
      flush()
      page = Number(heading[1])
      buffer = []
      continue
    }
    if (page > 0) buffer.push(line)
  }
  flush()
  return pages
}

/**
 * One snippet around a hit, with the match visible in context.
 * @param {string} text - the page text.
 * @param {number} index - match start.
 * @param {number} length - match length.
 * @returns {string} the snippet, whitespace collapsed.
 */
export function snippetAround(text, index, length) {
  const start = Math.max(0, index - SNIPPET_RADIUS)
  const end = Math.min(text.length, index + length + SNIPPET_RADIUS)
  const body = text.slice(start, end).replace(/\s+/gu, ' ').trim()
  return `${start > 0 ? '…' : ''}${body}${end < text.length ? '…' : ''}`
}

/**
 * Case-insensitive search over the chapter's pages, one hit per paragraph.
 *
 * A paragraph that names a word three times used to fill the whole result with
 * three snippets from the same place, hiding where else the chapter says it.
 * @param {Map<number, string>} pages - page number → text.
 * @param {string} query - what to look for.
 * @param {number} [limit] - stop after this many hits.
 * @returns {{ page: number, snippet: string }[]} hits in page order.
 */
export function findInPages(pages, query, limit = DEFAULT_FIND_HITS) {
  const needle = query.toLowerCase()
  const hits = []
  for (const page of [...pages.keys()].sort((left, right) => left - right)) {
    const text = pages.get(page) ?? ''
    const haystack = text.toLowerCase()
    const paragraphs = new Set()
    let from = 0
    while (hits.length < limit) {
      const index = haystack.indexOf(needle, from)
      if (index < 0) break
      const paragraph = text.slice(0, index).split(/\n[ \t]*\n/u).length
      if (!paragraphs.has(paragraph)) {
        paragraphs.add(paragraph)
        hits.push({ page, snippet: snippetAround(text, index, query.length) })
      }
      from = index + Math.max(1, needle.length)
    }
    if (hits.length >= limit) break
  }
  return hits
}

/**
 * Build both text tools from the services the plugin already owns.
 * @param {{
 *   config: { toolsDir: string },
 *   libraries: { active: () => Promise<object> },
 *   pending: { get: (id: string) => Promise<object | null> },
 *   titleOf: (sessionId: string) => Promise<string>,
 *   run: (script: string, args: string[]) => Promise<string>,
 *   chapters?: ReturnType<typeof createChapterLocator>,
 * }} deps - injected services.
 * @returns {{ text: object, find: object, applies: (sessionId: string) => Promise<boolean> }} the tools.
 */
export function createTextTools(deps) {
  const { config, run } = deps
  const chapters = deps.chapters ?? createChapterLocator(deps)
  const noText = new Map()

  /**
   * The chapter a session is in, plus its parsed text.
   * @param {string} sessionId - the session.
   * @param {string} toolName - which tool is asking, for the error.
   * @returns {Promise<{ target: object, pages: Map<number, string> }>} the text.
   */
  async function chapterText(sessionId, toolName) {
    const chapter = await chapters.chapterCached(sessionId)
    if (chapter === null) {
      throw new Error(`这个会话没有关联到书库章节，${toolName} 不可用。`)
    }
    const target = await chapters.chapterFile(chapter)
    if (target.ok !== true) throw new Error(target.message)
    const info = await stat(target.path).catch(() => null)
    const pdf = info === null ? undefined : { size: info.size, mtimeMs: Math.round(info.mtimeMs) }
    // A chapter that was OCR'd is read from that sidecar even when its own text
    // layer parses: the user asked for the recognition and paid for it, and on a
    // scanned chapter it is the only text that contains the words at all. A
    // stale sidecar (re-imported PDF) reads as null and falls through.
    const ocr = await loadOcr(target.library.libraryDir, target.book.id, target.chapter.code, pdf)
    if (ocr !== null) return { target, pages: parsePageText(ocr.markdown), source: 'ocr' }
    const identity = info === null ? target.path : `${target.path}|${info.size}|${Math.round(info.mtimeMs)}`
    const verdict = noText.get(identity)
    if (verdict !== undefined && Date.now() - verdict < NO_TEXT_TTL_MS) throw new Error(NO_TEXT_MESSAGE)
    try {
      const prepared = await prepareChapterText({
        script: join(config.toolsDir, 'pdf_text.py'),
        source: target.path,
        libraryDir: target.library.libraryDir,
        book: target.book.id,
        code: target.chapter.code,
        pdf,
        run,
      })
      // The base-session route may have cached a scan's page markers. A text
      // tool must still tell the model to use pdf_page, not return markers as
      // if they were the chapter's words.
      if (prepared.quality === 'low') throw Object.assign(new Error(NO_TEXT_MESSAGE), { code: 'no-text' })
    } catch (error) {
      if (error !== null && typeof error === 'object' && error.code === 'no-text') {
        if (noText.size > 200) noText.clear()
        noText.set(identity, Date.now())
        throw new Error(NO_TEXT_MESSAGE)
      }
      throw error
    }
    const markdown = await readChapterText(target.library.libraryDir, target.book.id, target.chapter.code)
    return { target, pages: parsePageText(markdown ?? ''), source: 'native' }
  }

  /**
   * Return the text of the requested pages.
   * @param {unknown} args - the model's arguments.
   * @param {{ agent?: { id: string } }} exec - the calling context.
   * @returns {Promise<object>} the result value rendered by `output.render`.
   */
  async function textExecute(args, exec) {
    const sessionId = exec !== null && exec !== undefined && exec.agent !== undefined ? exec.agent.id : ''
    const { target, pages, source } = await chapterText(sessionId, TEXT_TOOL_NAME)
    let requested = normalizePages(args !== null && typeof args === 'object' ? args.pages : undefined)
    if (requested.length === 0) {
      const remembered = getReaderPage(target.book.id, target.chapter.code)
      requested = [remembered > 0 ? remembered : 1]
    }
    const shown = []
    const skipped = []
    let text = ''
    let chars = 0
    let truncated = false
    for (const page of requested) {
      const body = pages.get(page)
      if (typeof body !== 'string' || body === '') {
        skipped.push(page)
        continue
      }
      let piece = `第 ${page} 页\n${body}`
      if (piece.length > MAX_TEXT_CHARS) {
        piece = `${piece.slice(0, MAX_TEXT_CHARS)}\n（这一页太长，后面截掉了）`
        truncated = true
      } else if (chars > 0 && chars + piece.length > MAX_TEXT_CHARS) {
        truncated = true
        break
      }
      text = text === '' ? piece : `${text}\n\n${piece}`
      chars += piece.length
      shown.push(page)
      if (truncated) break
    }
    if (shown.length === 0) {
      throw new Error(`第 ${requested.join('、')} 页没有文字（扫描页或超出章范围）；要看图就调 pdf_page。`)
    }
    return { book: target.book.id, code: target.chapter.code, pages: shown, text, chars, skipped, truncated, source }
  }

  /**
   * Find a word or phrase in the chapter's text.
   * @param {unknown} args - the model's arguments.
   * @param {{ agent?: { id: string } }} exec - the calling context.
   * @returns {Promise<object>} the result value rendered by `output.render`.
   */
  async function findExecute(args, exec) {
    const query = args !== null && typeof args === 'object' && typeof args.query === 'string' ? args.query.trim() : ''
    if (query === '') throw new Error('pdf_find 需要一个要查的词或短语（query）。')
    if (query.length > MAX_QUERY_CHARS) throw new Error(`查找词太长（最多 ${MAX_QUERY_CHARS} 个字符），换一个更短的词。`)
    const limit = normalizeLimit(args !== null && typeof args === 'object' ? args.limit : undefined)
    const sessionId = exec !== null && exec !== undefined && exec.agent !== undefined ? exec.agent.id : ''
    const { target, pages, source } = await chapterText(sessionId, FIND_TOOL_NAME)
    const hits = findInPages(pages, query, limit)
    return { book: target.book.id, code: target.chapter.code, query, hits, pages: pages.size, source }
  }

  /**
   * Whether both tools should be visible in one session. Each tool definition
   * carries it: `index.js` registers every row with `tool.applies(id)`, and
   * DSH resolves that condition per step, so a predicate on the wrapper alone
   * would throw there and fail the whole step (`TOOL_ACTIVATION_FAILED`).
   * @param {string} sessionId - the session.
   * @returns {Promise<boolean>} true for a chapter conversation.
   */
  const applies = async sessionId => (await chapters.chapterCached(sessionId)) !== null

  const text = {
    name: TEXT_TOOL_NAME,
    description: '取这一章某些页的文字（不是图片），用来核对原话、定理编号、页码引用。扫描件经 OCR 后这里返回识别文本，结果里的 source 会写明是原生文字层还是 OCR；未 OCR 的扫描件会提示改用 pdf_page。一次最多 8 页；不给页码就是读者此刻所在的那页。',
    parameters: {
      type: 'object',
      properties: {
        pages: pagesSchema({ max: MAX_TEXT_PAGES, what: '取文字', unit: '页' }),
      },
      additionalProperties: false,
    },
    output: {
      schema: {
        type: 'object',
        properties: {
          book: { type: 'string' },
          code: { type: 'string' },
          pages: { type: 'array', items: { type: 'integer' } },
          text: { type: 'string' },
          chars: { type: 'integer' },
          skipped: { type: 'array', items: { type: 'integer' } },
          truncated: { type: 'boolean' },
          source: { type: 'string', enum: ['native', 'ocr'] },
        },
        required: ['book', 'code', 'pages', 'text', 'chars', 'skipped', 'truncated', 'source'],
        additionalProperties: false,
      },
      render: (args, value) => {
        const skipped = value.skipped.length === 0 ? '' : `；第 ${value.skipped.join('、')} 页没有文字`
        const cut = value.truncated ? '\n（超出单次上限，后面的页没有显示；需要就再调一次。）' : ''
        const label = value.source === 'ocr' ? 'OCR 识别文本（这本是扫描件，不是原生文字层）' : '原生文字层'
        return [{
          type: 'text',
          text: `${value.book} · ${value.code} · 第 ${value.pages.join('、')} 页（${label}）${skipped}\n\n${value.text}${cut}`,
        }]
      },
    },
    execute: textExecute,
    applies,
  }

  const find = {
    name: FIND_TOOL_NAME,
    description: '在这一章的文字里找词或短语，返回命中的页码和前后文（同一段只回一条，避免一段占满结果）。问「哪里定义 / 第几页讲到 X」时先用它；扫描件经 OCR 后返回识别文本，source 会写明来源；未 OCR 的扫描件会提示改用 pdf_page。',
    parameters: {
      type: 'object',
      properties: {
        query: {
          type: 'string',
          minLength: 1,
          maxLength: MAX_QUERY_CHARS,
          description: '要找的词或短语（不区分大小写）。定理名、符号名、一句原文都行。',
        },
        limit: {
          type: 'integer',
          minimum: 1,
          maximum: MAX_FIND_HITS,
          description: '最多返回几处命中，默认 5。',
        },
      },
      required: ['query'],
      additionalProperties: false,
    },
    output: {
      schema: {
        type: 'object',
        properties: {
          book: { type: 'string' },
          code: { type: 'string' },
          query: { type: 'string' },
          hits: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                page: { type: 'integer' },
                snippet: { type: 'string' },
              },
              required: ['page', 'snippet'],
              additionalProperties: false,
            },
          },
          pages: { type: 'integer' },
          source: { type: 'string', enum: ['native', 'ocr'] },
        },
        required: ['book', 'code', 'query', 'hits', 'pages', 'source'],
        additionalProperties: false,
      },
      render: (args, value) => {
        const label = value.source === 'ocr' ? 'OCR 识别文本（这本是扫描件，不是原生文字层）' : '原生文字层'
        if (value.hits.length === 0) {
          return [{
            type: 'text',
            text: `${value.book} · ${value.code}（${label}）：没有找到「${value.query}」。可以换个词，或直接调 pdf_page 看页。`,
          }]
        }
        const lines = value.hits.map(hit => `第 ${hit.page} 页：${hit.snippet}`)
        return [{
          type: 'text',
          text: `${value.book} · ${value.code} · 「${value.query}」命中 ${value.hits.length} 处（${label}，同一段只列一条）\n\n${lines.join('\n')}`,
        }]
      },
    },
    execute: findExecute,
    applies,
  }

  return {
    text,
    find,
    /** The same predicate, for callers that build both tools at once. */
    applies,
  }
}
