/**
 * Read-only library access for general conversations (G4).
 *
 * The native chat preset has no filesystem tools. This one tool exposes only
 * catalog/chapter reads and the user's own reading records; it never writes
 * notebooks, annotations, products, shelves, or the catalog. Registration is
 * gated by the general-session registry in index.js, so other chat sessions
 * never see it.
 *
 * @module dsh-pdf-workbench/general-library-tool
 */
import { stat } from 'node:fs/promises'
import { join } from 'node:path'

import { listArtifacts, readArtifact, resolveChapter } from './artifacts.js'
import { prepareChapterText, readChapterText as readCachedChapterText } from './chapter-text.js'
import { loadOcrDurable } from './ocr.js'
import { readAnnotations } from './stores/annotations.js'
import { readBookmarks } from './stores/bookmarks.js'
import { listJournalDays, readJournal } from './stores/journal.js'
import { readNotebook } from './stores/notebook.js'
import { readState } from './stores/state.js'
import { normalizePages, parsePageText } from './text-tool.js'

/** The registered model-facing tool name. */
export const GENERAL_LIBRARY_TOOL_NAME = 'general_library_read'

const ACTIONS = ['list', 'toc', 'text', 'pages', 'notes', 'annotations', 'bookmarks', 'artifacts', 'artifact', 'reading', 'journal']
const MAX_TEXT_CHARS = 12000
const MAX_ARTIFACT_CHARS = 18000
const MAX_JOURNAL_DAYS = 60

function textOf(value) {
  return typeof value === 'string' ? value.trim() : ''
}

function boundedInt(value, fallback, min, max) {
  const number = Math.round(Number(value))
  return Number.isFinite(number) ? Math.max(min, Math.min(max, number)) : fallback
}

function excerpt(value, max) {
  const text = typeof value === 'string' ? value : ''
  const chars = Array.from(text)
  return chars.length > max ? { text: chars.slice(0, max).join(''), truncated: true } : { text, truncated: false }
}

function bookSummary(book, state) {
  const position = state.reader !== null && state.reader !== undefined && state.reader.bookId === book.id
    ? { code: state.reader.code, page: state.reader.page, name: state.reader.name, mode: state.reader.mode }
    : null
  return {
    id: book.id,
    title: book.title,
    author: book.author,
    format: book.whole === true ? 'whole-pdf' : book.loose === true ? 'loose-pdf' : 'split-pdf',
    whole: book.whole === true,
    loose: book.loose === true,
    chapterCount: Array.isArray(book.chapters) ? book.chapters.length : 0,
    currentReading: position,
  }
}

function chapterSummary(chapter) {
  return {
    code: chapter.code,
    title: chapter.title,
    kind: chapter.kind,
    pages: chapter.pages,
    // Real catalogs carry `from` only when a chapter file was page-split
    // (`to` is never present), and DSH rejects tool output whose own
    // properties hold `undefined`. Emit the optional bounds only when known.
    ...(chapter.from === undefined ? {} : { from: chapter.from }),
    ...(chapter.to === undefined ? {} : { to: chapter.to }),
    ...(chapter.whole === true ? { whole: true } : {}),
    ...(chapter.loose === true ? { loose: true } : {}),
  }
}

function boundedNoteCard(card) {
  return {
    ...card,
    blocks: Array.isArray(card.blocks)
      ? card.blocks.map(block => {
        const next = { ...block }
        if (typeof next.text === 'string' && next.text.length > 4000) {
          next.text = `${next.text.slice(0, 4000)}…`
          next.truncated = true
        }
        return next
      })
      : [],
  }
}

/**
 * Build the DSH tool.
 * @param {{
 *   config: {toolsDir: string, statePath: string, artifactDir?: string},
 *   libraries: {active: () => Promise<object | null>},
 *   chapters: {catalogFor: (library: object) => Promise<object>},
 *   pageTool: {execute: (args: object, exec: object) => Promise<object>},
 *   runText: (script: string, args: string[]) => Promise<string>,
 *   applies: (sessionId: string) => boolean | Promise<boolean>,
 * }} deps - injected Host services.
 * @returns {object} ToolDefinition with its own per-session visibility predicate.
 */
export function createGeneralLibraryTool(deps) {
  const { config, libraries, chapters, pageTool, runText, applies, vault = null } = deps

  async function activeLibrary() {
    const library = await libraries.active()
    if (library === null || library === undefined || typeof library.libraryDir !== 'string' || library.libraryDir === '') {
      throw new Error('还没有书库，请先在书库页添加一个。')
    }
    return library
  }

  async function chapterContext(args) {
    const library = await activeLibrary()
    const catalog = await chapters.catalogFor(library)
    const match = resolveChapter(catalog, textOf(args.bookId), textOf(args.code).toLowerCase())
    if (match.ok !== true) throw new Error(`${match.message}。先用 action=toc 和 bookId 查看章节目录。`)
    const target = await chapters.chapterFile({ book: match.book.id, code: match.chapter.code })
    if (target.ok !== true) throw new Error(target.message)
    return { library, book: target.book, chapter: target.chapter, path: target.path }
  }

  async function readCatalog(library, state) {
    const catalog = await chapters.catalogFor(library)
    return {
      ok: true,
      action: 'list',
      library: { id: library.id, name: library.name },
      books: catalog.books.map(book => bookSummary(book, state)),
      warnings: Array.isArray(catalog.warnings) ? catalog.warnings.slice(0, 10) : [],
    }
  }

  async function toc(library, args) {
    const catalog = await chapters.catalogFor(library)
    const wanted = textOf(args.bookId)
    const book = catalog.books.find(item => item.id === wanted)
      ?? catalog.books.find(item => item.title === wanted)
    if (book === undefined) throw new Error('没有找到这本书。先用 action=list 看可用书籍及其 id。')
    return {
      ok: true,
      action: 'toc',
      book: { id: book.id, title: book.title, author: book.author, format: book.whole === true ? 'whole-pdf' : 'split-pdf' },
      chapters: (Array.isArray(book.chapters) ? book.chapters : []).map(chapterSummary),
    }
  }

  async function readChapterText(context, args) {
    const info = await stat(context.path).catch(() => null)
    const pdf = info === null ? undefined : { size: info.size, mtimeMs: Math.round(info.mtimeMs) }
    const ocr = (await loadOcrDurable(vault, context.library.libraryDir, context.book.id, context.chapter.code, context.path, pdf)).existing
    let source = 'native'
    let markdown = ''
    let pageCount = 0
    let quality = 'ok'
    if (ocr !== null) {
      source = 'ocr'
      markdown = ocr.markdown
    } else {
      const cached = await readCachedChapterText(context.library.libraryDir, context.book.id, context.chapter.code)
      if (cached !== null) {
        markdown = cached
        pageCount = (markdown.match(/^## 第 /gm) ?? []).length
      } else {
        try {
          const prepared = await prepareChapterText({
            script: join(config.toolsDir, 'pdf_text.py'), source: context.path,
            libraryDir: context.library.libraryDir, book: context.book.id, code: context.chapter.code,
            run: runText, ...(pdf === undefined ? {} : { pdf }),
          })
          pageCount = prepared.pageCount
          quality = prepared.quality
          markdown = await readCachedChapterText(context.library.libraryDir, context.book.id, context.chapter.code) ?? ''
        } catch (error) {
          if (error !== null && typeof error === 'object' && error.code === 'no-text') {
            return {
              ok: true, action: 'text', book: { id: context.book.id, title: context.book.title },
              code: context.chapter.code, source: 'none', pages: [], note: '这一章没有可提取的文字层（可能是扫描件），请改用 action=pages 看页。',
            }
          }
          throw error
        }
      }
    }
    const pageMap = parsePageText(markdown)
    pageCount = pageCount > 0 ? pageCount : (pageMap.size > 0 ? Math.max(...pageMap.keys()) : 0)
    const available = [...pageMap.keys()].sort((left, right) => left - right)
    const requested = args.pages === undefined || args.pages === null || args.pages === ''
      ? available.slice(0, 8) : normalizePages(args.pages)
    let remaining = MAX_TEXT_CHARS
    const pages = []
    for (const page of requested) {
      const body = pageMap.get(page)
      if (body === undefined || remaining <= 0) continue
      const slice = Array.from(body).slice(0, remaining).join('')
      pages.push({ page, text: slice })
      remaining -= Array.from(slice).length
    }
    const remainingPages = available.filter(page => !requested.includes(page))
    return {
      ok: true, action: 'text', book: { id: context.book.id, title: context.book.title },
      code: context.chapter.code, source, quality, pageCount, pages,
      availableTextPages: available, omittedPages: remainingPages.length,
      truncated: remaining <= 0 || pages.length < requested.length,
      citation: `《${context.book.title}》${context.chapter.code} 第 ${pages.map(page => page.page).join('、') || '—'} 页`,
    }
  }

  async function notes(context, args) {
    const notebook = await readNotebook(context.library, context.book.id, context.chapter.code)
    const all = notebook.cards.filter(card => card.deletedAt === null || card.deletedAt === undefined)
    const offset = boundedInt(args.offset, 0, 0, 100000)
    const limit = boundedInt(args.limit, 20, 1, 50)
    const selected = all.slice(offset, offset + limit).map(boundedNoteCard)
    return {
      ok: true, action: 'notes', book: { id: context.book.id, title: context.book.title },
      code: context.chapter.code, totalCards: all.length, offset, cards: selected,
      truncated: offset + selected.length < all.length,
    }
  }

  async function annotations(context, args) {
    const mirror = await readAnnotations(context.library.libraryDir, context.book.id, context.chapter.code)
    const pages = Object.entries(mirror.pages).map(([page, entry]) => ({ page: Number(page), ...entry }))
      .filter(entry => entry.annots.length > 0 || entry.masks.length > 0)
      .sort((left, right) => left.page - right.page)
    const limit = boundedInt(args.limit, 20, 1, 100)
    return {
      ok: true, action: 'annotations', book: { id: context.book.id, title: context.book.title }, code: context.chapter.code,
      totalPages: pages.length, pages: pages.slice(0, limit), truncated: pages.length > limit,
    }
  }

  async function bookmarks(context, args) {
    const result = await readBookmarks(context.library.libraryDir, context.book.id, context.chapter.code)
    const limit = boundedInt(args.limit, 100, 1, 300)
    return {
      ok: true, action: 'bookmarks', book: { id: context.book.id, title: context.book.title }, code: context.chapter.code,
      total: result.bookmarks.length, bookmarks: result.bookmarks.slice(0, limit), truncated: result.bookmarks.length > limit,
    }
  }

  async function artifacts(context, args) {
    const listing = await listArtifacts({ artifactDir: context.library.artifactDir }, context.book, context.chapter)
    const limit = boundedInt(args.limit, 100, 1, 300)
    return {
      ok: true, action: 'artifacts', book: { id: context.book.id, title: context.book.title }, code: context.chapter.code,
      total: listing.artifacts.length, artifacts: listing.artifacts.slice(0, limit).map(item => ({
        name: item.name, kind: item.kind, size: item.size,
      })),
      truncated: listing.truncated || listing.artifacts.length > limit, missing: listing.missing === true,
    }
  }

  async function artifact(context, args) {
    const name = textOf(args.name)
    if (name === '') throw new Error('请用 action=artifacts 取得 name，再读取文本产物。')
    const result = await readArtifact({ artifactDir: context.library.artifactDir }, context.book, context.chapter, name)
    if (result.ok !== true) return { ok: false, action: 'artifact', reason: result.reason, name }
    const clipped = excerpt(result.text, MAX_ARTIFACT_CHARS)
    return {
      ok: true, action: 'artifact', book: { id: context.book.id, title: context.book.title }, code: context.chapter.code,
      name: result.name, kind: result.kind, size: result.size, encoding: result.encoding,
      truncated: result.truncated || clipped.truncated, text: clipped.text,
    }
  }

  async function reading(library) {
    const state = await readState(config.statePath)
    const catalog = await chapters.catalogFor(library)
    const book = state.reader === null ? null : catalog.books.find(item => item.id === state.reader.bookId) ?? null
    return {
      ok: true, action: 'reading', view: state.view, bookId: state.bookId, activeChapter: state.activeChapter,
      reader: state.reader, readerBookTitle: book === null ? '' : book.title, updatedAt: state.updatedAt,
    }
  }

  async function journal(library, args) {
    const day = textOf(args.day)
    if (day !== '') {
      const note = await readJournal(library.libraryDir, day)
      return { ok: true, action: 'journal', day: note.day, chars: note.chars, markdown: note.markdown }
    }
    const result = await listJournalDays(library.libraryDir, textOf(args.from), textOf(args.to), textOf(args.query))
    const days = result.days.slice(-MAX_JOURNAL_DAYS)
    return { ok: true, action: 'journal', total: result.days.length, days, truncated: result.days.length > days.length }
  }

  /**
   * @param {unknown} args - model arguments.
   * @param {{agent?: {id: string}}} exec - calling agent.
   * @returns {Promise<object>} structured JSON value, or page-image blocks.
   */
  async function execute(args, exec) {
    const record = args !== null && typeof args === 'object' && !Array.isArray(args) ? args : {}
    const action = textOf(record.action) || 'list'
    try {
      if (!ACTIONS.includes(action)) return { ok: false, action, error: `未知 action。可用：${ACTIONS.join('、')}` }
      const library = await activeLibrary()
      if (action === 'list') return await readCatalog(library, await readState(config.statePath))
      if (action === 'toc') return await toc(library, record)
      if (action === 'reading') return await reading(library)
      if (action === 'journal') return await journal(library, record)
      const context = await chapterContext(record)
      if (action === 'text') return await readChapterText(context, record)
      if (action === 'notes') return await notes(context, record)
      if (action === 'annotations') return await annotations(context, record)
      if (action === 'bookmarks') return await bookmarks(context, record)
      if (action === 'artifacts') return await artifacts(context, record)
      if (action === 'artifact') return await artifact(context, record)
      const rendered = await pageTool.execute({
        path: context.path, pages: record.pages === undefined || record.pages === null || record.pages === '' ? [1] : record.pages,
        ...(typeof record.detail === 'string' ? { detail: record.detail } : {}),
      }, exec)
      return {
        ok: true, action: 'pages', bookId: context.book.id, bookTitle: context.book.title, code: context.chapter.code,
        detail: rendered.detail, pages: rendered.pages, images: rendered.images, skipped: rendered.skipped,
        citation: `《${context.book.title}》${context.chapter.code} 第 ${rendered.pages.join('、') || '—'} 页`,
      }
    } catch (error) {
      return { ok: false, action, error: String(error !== null && typeof error === 'object' && error.message ? error.message : error) }
    }
  }

  return {
    name: GENERAL_LIBRARY_TOOL_NAME,
    description: '只读查阅用户当前启用的书库，只用于回答用户问题，绝不写入或修改书库。先用 action=list 看书籍及其 id；用 action=toc 加 bookId 看章节目录；再用 bookId+code 按需查正文/OCR 文字（text，可用 pages 取页，省略先给前 8 页，单次最多 8 页/约 12000 字）、页图（pages，可加 detail=scan/read）、笔记卡片（notes）、批注（annotations）、书签（bookmarks）、产物列表（artifacts）与文本产物（artifact 加 name）。action=reading 读取阅读位置，action=journal 列出阅读日记（可加 day/query）。需要哪一部分才调用哪一步；回答中注明书名、章节、页码、笔记地址或产物名作为来源。',
    parameters: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ACTIONS, description: 'list=书籍总览；toc=某本书的章节；text=章节文字；pages=页图；notes=笔记卡片；annotations=批注；bookmarks=书签；artifacts/artifact=产物列表/文本产物；reading=阅读位置；journal=阅读日记。' },
        bookId: { type: 'string', description: 'action=list 返回的 book.id（toc 也接受精确书名）。' },
        code: { type: 'string', description: '章节代码，如 c01；可从 action=toc 获得。text/pages/notes/annotations/bookmarks/artifacts/artifact 必填。' },
        pages: { description: 'text/pages 要看的页码：整数、数组或 "1-3"；text 最多 8 页，pages 按 detail 最多 4 或 8 页。' },
        detail: { type: 'string', enum: ['read', 'scan'], description: 'pages 页图画质：read 高清（默认，≤4 页）或 scan 低清（≤8 页）。' },
        name: { type: 'string', description: 'artifact 的产物文件名，来自 action=artifacts。' },
        limit: { type: 'integer', description: 'notes/annotations/bookmarks/artifacts 最多返回多少项。' },
        offset: { type: 'integer', description: 'notes 的卡片起始偏移，默认 0。' },
        day: { type: 'string', description: 'journal 的日期 YYYY-MM-DD；不给则列日记。' },
        from: { type: 'string', description: 'journal 列表起始日期。' },
        to: { type: 'string', description: 'journal 列表结束日期。' },
        query: { type: 'string', description: 'journal 列表关键词。' },
      },
      required: ['action'],
      additionalProperties: false,
    },
    output: {
      schema: {
        type: 'object',
        properties: {
          ok: { type: 'boolean' }, action: { type: 'string' },
          images: { type: 'array', items: { type: 'object', additionalProperties: true } },
        },
        required: ['ok', 'action'],
        additionalProperties: true,
      },
      render: (args, value) => {
        if (value !== null && typeof value === 'object' && value.action === 'pages' && Array.isArray(value.images)) {
          const pages = Array.isArray(value.pages) ? value.pages : []
          const blocks = [{
            type: 'text',
            text: `《${value.bookTitle ?? value.book ?? ''}》${value.code ?? ''} · 第 ${pages.join('、') || '—'} 页${value.detail === 'scan' ? '（低清定位）' : ''}`,
          }]
          for (const image of value.images) blocks.push({ type: 'image', attachment: image })
          return blocks
        }
        return [{ type: 'text', text: JSON.stringify(value) }]
      },
    },
    execute,
    applies,
  }
}
