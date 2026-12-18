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
import { readdir, stat } from 'node:fs/promises'
import { join } from 'node:path'

import { chapterArtifactDir } from './artifacts.js'
import { prepareChapterText, readChapterText } from './chapter-text.js'
import { loadOcrDurable } from './ocr.js'
import { createChapterLocator } from './page-tool.js'
import { pagesSchema, readPages } from './page-spec.js'
import { getReaderPage } from './reader-page.js'

/** The registered tool names. */
export const TEXT_TOOL_NAME = 'pdf_text'
export const FIND_TOOL_NAME = 'pdf_find'
export const INDEX_TOOL_NAME = 'chapter_index'

/** 章节索引里每节最多列几个编号条目。 */
const INDEX_ITEMS_PER_SECTION = 12

/** 节号：`§4.1`（OCR 偶尔断成 `§ 4.1`）。 */
const SECTION_RE = /§\s*(\d+(?:\.\d+)?)/u

/** 页首常印「书页号 + 书名」：`126 代数学基础（下册）`。 */
const HEADER_PAGE_RE = /^\s*(\d{1,4})\s+\S/u

/** 定理/定义一类的编号条目：`定理 4.1.1`、`例 3`。 */
const ITEM_RE = /^(定理|定义|引理|推论|命题|公理|公式|例)\s*([\d.]+)/u

/**
 * 压缩一页文字：页首行 + 编号条目 + 节标题，砍掉叙述与推导。
 *
 * 2026-12-09 真机：一次 `pdf_text [54–58]` 把例 3 的整段积分都送了回来，作者
 * 真正要的只有「定义 1 的公式、f̂ 的归一因子、(21)(22) 编号」。
 * @param {string} body - 一页的文本。
 * @returns {string} 骨架文本。
 */
export function skeletonOf(body) {
  const lines = String(body).split('\n').map(line => line.trim()).filter(line => line !== '')
  if (lines.length === 0) return ''
  const picked = [lines[0]]
  for (const line of lines.slice(1)) {
    if (!SECTION_RE.test(line) && !ITEM_RE.test(line) && !/^[（(]\s*\d+\s*[）)]/u.test(line)) continue
    picked.push(line.length > 70 ? `${line.slice(0, 70)}…` : line)
    if (picked.length >= 14) break
  }
  return picked.join('\n')
}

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
 *   vault?: { readVerified: Function, embed: Function } | null,
 * }} deps - injected services.
 * @returns {{ text: object, find: object, index: object, applies: (sessionId: string) => Promise<boolean> }} the tools.
 */
export function createTextTools(deps) {
  const { config, run } = deps
  const chapters = deps.chapters ?? createChapterLocator(deps)
  const vault = deps.vault ?? null
  const noText = new Map()

  /**
   * The chapter a session is in, plus its parsed text.
   * @param {string} sessionId - the session.
   * @param {string} toolName - which tool is asking, for the error.
   * @returns {Promise<{ target: object, pages: Map<number, string>, source: 'ocr' | 'native' }>} the text.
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
    const ocr = (await loadOcrDurable(vault, target.library.libraryDir, target.book.id, target.chapter.code, target.path, pdf)).existing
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
    const input = /** @type {Record<string, unknown>} */ (args !== null && typeof args === 'object' ? args : {})
    const sessionId = exec !== null && exec !== undefined && exec.agent !== undefined ? exec.agent.id : ''
    const { target, pages, source } = await chapterText(sessionId, TEXT_TOOL_NAME)
    const skeleton = input.mode === 'skeleton'
    let requested = normalizePages(input.pages)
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
      const content = skeleton ? skeletonOf(body) : body
      let piece = `第 ${page} 页\n${content}`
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
    return { book: target.book.id, code: target.chapter.code, pages: shown, text, chars, skipped, truncated, source, skeleton }
  }

  /**
   * Find a word or phrase in the chapter's text.
   * @param {unknown} args - the model's arguments.
   * @param {{ agent?: { id: string } }} exec - the calling context.
   * @returns {Promise<object>} the result value rendered by `output.render`.
   */
  async function findExecute(args, exec) {
    const input = /** @type {Record<string, unknown>} */ (args !== null && typeof args === 'object' ? args : {})
    const query = typeof input.query === 'string' ? input.query.trim() : ''
    if (query === '') throw new Error('pdf_find 需要一个要查的词或短语（query）。')
    if (query.length > MAX_QUERY_CHARS) throw new Error(`查找词太长（最多 ${MAX_QUERY_CHARS} 个字符），换一个更短的词。`)
    const limit = normalizeLimit(input.limit)
    const sessionId = exec !== null && exec !== undefined && exec.agent !== undefined ? exec.agent.id : ''
    const { target, pages, source } = await chapterText(sessionId, FIND_TOOL_NAME)
    const hits = findInPages(pages, query, limit)
    return { book: target.book.id, code: target.chapter.code, query, hits, pages: pages.size, source }
  }

  /**
   * The chapter's own index: one table for every section, plus the products.
   *
   * 2026-12-09 真机复盘：作者为了「这章有几节、每节起始页、本章做过导读没有」
   * 花了 5 次往返（先猜产物路径 read 报错，再取 4 页核对节标题）。这些都能从
   * 已经缓存好的 `text.md` / OCR 文本里数出来，一次调用给出。
   * @param {unknown} args - the model's arguments (none yet).
   * @param {{ agent?: { id: string } }} exec - the calling context.
   * @returns {Promise<object>} the index value rendered by `output.render`.
   */
  async function indexExecute(args, exec) {
    const sessionId = exec !== null && exec !== undefined && exec.agent !== undefined ? exec.agent.id : ''
    const { target, pages, source } = await chapterText(sessionId, INDEX_TOOL_NAME)
    const sections = []
    const byCode = new Map()
    const mismatches = []
    let expected = 0
    const ordered = [...pages.keys()].sort((left, right) => left - right)
    for (const page of ordered) {
      const lines = String(pages.get(page) ?? '').split('\n').map(line => line.trim()).filter(line => line !== '')
      if (lines.length === 0) continue
      const headerPage = HEADER_PAGE_RE.exec(lines[0])
      const bookPage = headerPage === null ? 0 : Number(headerPage[1])
      let current = sections.length === 0 ? null : sections[sections.length - 1]
      for (const line of lines) {
        const section = SECTION_RE.exec(line)
        if (section !== null && !byCode.has(section[1])) {
          const title = line.replace(SECTION_RE, '').replace(/^[\s·:：、.-]+/u, '').slice(0, 40)
          current = { code: section[1], title, page, bookPage, items: [] }
          sections.push(current)
          byCode.set(section[1], current)
          const numeric = Number(section[1].split('.')[0] || 0) + (section[1].includes('.') ? Number(section[1].split('.')[1]) / 100 : 0)
          if (expected > 0 && numeric < expected - 0.0001) {
            mismatches.push({ page, code: section[1], previous: sections[sections.length - 2]?.code ?? '' })
          }
          expected = Math.max(expected, numeric)
          continue
        }
        const item = ITEM_RE.exec(line)
        if (item !== null && current !== null && current.items.length < INDEX_ITEMS_PER_SECTION) {
          current.items.push(`${item[1]} ${item[2]}`)
        }
      }
    }
    // 产物区：文件名 + 大小 + 修改时间；有没有导读/笔记一眼可见。
    const dir = chapterArtifactDir({ artifactDir: target.library.artifactDir }, target.book.id, target.chapter.code)
    const products = []
    for (const entry of await readdir(dir, { withFileTypes: true }).catch(() => [])) {
      if (!entry.isFile()) continue
      const info = await stat(join(dir, entry.name)).catch(() => null)
      if (info === null) continue
      products.push({ name: entry.name, bytes: info.size, updatedAt: new Date(info.mtimeMs).toISOString().slice(0, 16).replace('T', ' ') })
    }
    products.sort((left, right) => left.name.localeCompare(right.name, 'zh'))
    return {
      book: target.book.id,
      code: target.chapter.code,
      pages: pages.size,
      source,
      sections,
      mismatches,
      products,
      hasGuide: products.some(item => item.name.includes('导读')),
    }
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
    description: '取这一章某些页的文字（不是图片），用来核对原话、定理编号、页码引用。扫描件经 OCR 后这里返回识别文本，结果里的 source 会写明是原生文字层还是 OCR；未 OCR 的扫描件会提示改用 pdf_page。一次最多 8 页；不给页码就是读者此刻所在的那页。要「这章有哪些定理/定义、每页讲什么」这种骨架时传 mode:"skeleton"，只回页首行与编号条目，省 token。',
    parameters: {
      type: 'object',
      properties: {
        pages: pagesSchema({ max: MAX_TEXT_PAGES, what: '取文字', unit: '页' }),
        mode: {
          type: 'string',
          enum: ['full', 'skeleton'],
          description: 'full（默认）= 整页文字；skeleton = 每页只留页首行 + 定理/定义/引理/推论/公式/例 的编号行，用来快速定位。',
        },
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
          skeleton: { type: 'boolean' },
          source: { type: 'string', enum: ['native', 'ocr'] },
        },
        required: ['book', 'code', 'pages', 'text', 'chars', 'skipped', 'truncated', 'source'],
        additionalProperties: false,
      },
      render: (args, value) => {
        const skipped = value.skipped.length === 0 ? '' : `；第 ${value.skipped.join('、')} 页没有文字`
        const cut = value.truncated ? '\n（超出单次上限，后面的页没有显示；需要就再调一次。）' : ''
        const label = value.source === 'ocr' ? 'OCR 识别文本（这本是扫描件，不是原生文字层）' : '原生文字层'
        const shape = value.skeleton === true ? '，骨架：页首行 + 编号条目' : ''
        return [{
          type: 'text',
          text: `${value.book} · ${value.code} · 第 ${value.pages.join('、')} 页（${label}${shape}）${skipped}\n\n${value.text}${cut}`,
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

  const index = {
    name: INDEX_TOOL_NAME,
    description: '一次给出本章索引：每节的编号、页首标题、PDF 页、书上印的页码、该节的定理/定义编号，以及本章产物区里已有哪些文件（有没有导读、哪些笔记）。要判断「这章有几节 / 某节从第几页起 / 本章做过导读没有」时先用它：不要靠猜路径 read，也不要为了核对节标题去取页。',
    parameters: {
      type: 'object',
      properties: {},
      additionalProperties: false,
    },
    output: {
      schema: {
        type: 'object',
        properties: {
          book: { type: 'string' },
          code: { type: 'string' },
          pages: { type: 'integer' },
          source: { type: 'string', enum: ['native', 'ocr'] },
          hasGuide: { type: 'boolean' },
          sections: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                code: { type: 'string' },
                title: { type: 'string' },
                page: { type: 'integer' },
                bookPage: { type: 'integer' },
                items: { type: 'array', items: { type: 'string' } },
              },
              required: ['code', 'title', 'page', 'bookPage', 'items'],
              additionalProperties: false,
            },
          },
          mismatches: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                page: { type: 'integer' },
                code: { type: 'string' },
                previous: { type: 'string' },
              },
              required: ['page', 'code', 'previous'],
              additionalProperties: false,
            },
          },
          products: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                name: { type: 'string' },
                bytes: { type: 'integer' },
                updatedAt: { type: 'string' },
              },
              required: ['name', 'bytes', 'updatedAt'],
              additionalProperties: false,
            },
          },
        },
        required: ['book', 'code', 'pages', 'source', 'hasGuide', 'sections', 'mismatches', 'products'],
        additionalProperties: false,
      },
      render: (args, value) => {
        const label = value.source === 'ocr' ? 'OCR 识别文本' : '原生文字层'
        const lines = [`${value.book} · ${value.code} · ${value.pages} 页（${label}）`]
        if (value.sections.length === 0) {
          lines.push('小节：没有识别出 §x.y 标记（扫描件的 OCR 可能丢了节号）；用 pdf_find 找一个节名，或调 pdf_page 看目录页。')
        } else {
          lines.push(`小节（${value.sections.length}）：`)
          for (const section of value.sections.slice(0, 20)) {
            const book = section.bookPage > 0 ? `书页 ${section.bookPage}` : '书页未印/未识别'
            const items = section.items.length === 0 ? '' : ` — ${section.items.join('、')}`
            lines.push(`  §${section.code} ${section.title} — PDF p${section.page} / ${book}${items}`)
          }
        }
        if (value.mismatches.length > 0) {
          const first = value.mismatches[0]
          lines.push(`⚠ 页首节号与章内顺序不一致：p${first.page} 出现 §${first.code}，上一节是 §${first.previous}（书本身可能印错，引用页码前先核一页）。`)
        }
        const list = value.products.length === 0
          ? '本章还没有产物。'
          : `${value.products.length} 个：${value.products.slice(0, 12).map(item => `${item.name}（${Math.round(item.bytes / 1024)} KB，${item.updatedAt}）`).join('；')}`
        lines.push(`产物：${list}`)
        lines.push(value.hasGuide ? '本章已经有导读（章首）。' : '本章还没有导读（章首）。')
        return [{ type: 'text', text: lines.join('\n') }]
      },
    },
    execute: indexExecute,
    applies,
  }

  return {
    text,
    find,
    index,
    /** The same predicate, for callers that build both tools at once. */
    applies,
  }
}
