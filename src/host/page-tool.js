/**
 * `pdf_page`: the one way a reader conversation is allowed to look at a page.
 *
 * A scanned chapter has no text layer, so the model used to reach for its
 * general tools — `pwsh` plus a locally installed PDF script, then `read_image`
 * two pages at a time. That cost one full round trip per pair of pages: a
 * 45-page chapter took twenty-odd round trips before it could answer.
 *
 * This tool turns that crawl into a single call: it renders up to four pages at
 * the reader's own preview width, stores them as attachments and returns them
 * as images, so the model sees the pages in one step. The pages come from the
 * same thumbnail cache the reader displays, at the same width, so nothing is
 * rendered twice.
 *
 * @module dsh-pdf-workbench/page-tool
 */
import { createHash } from 'node:crypto'
import { existsSync } from 'node:fs'
import { readFile, realpath, stat } from 'node:fs/promises'
import { basename, isAbsolute, join, sep } from 'node:path'

import { resolveChapter } from './artifacts.js'
import { loadCatalog } from './index-source.js'
import { pagesSchema, readPages } from './page-spec.js'
import { chapterPdfPath } from './pdf-source.js'
import { getReaderPage } from './reader-page.js'

/** The registered tool name. */
export const PAGE_TOOL_NAME = 'pdf_page'

/** Reading width: the reader's preview size, already cached for every shown page. */
export const PAGE_IMAGE_WIDTH = 1600

/**
 * Locating width: one whole page is still a readable heading map at 720px, and
 * it costs about a fifth of the pixels of a reading image. Finding which pages a
 * section or an exercise set lives on used to mean four full-page images per
 * call, and those images then sat in the conversation for the rest of the task.
 */
export const SCAN_IMAGE_WIDTH = 720

/** One call may look at this many pages; more is a crawl wearing a tool's name. */
export const MAX_PAGES = 4

/** Locating tolerates more pages per call: each one costs a fifth of the pixels. */
export const MAX_SCAN_PAGES = 8

/** The two image qualities `pdf_page` can render. */
export const PAGE_DETAILS = ['read', 'scan']

/**
 * @param {unknown} detail - the model's `detail` argument.
 * @returns {'read'|'scan'} the quality, defaulting to a reading image.
 */
export function normalizeDetail(detail) {
  return detail === 'scan' ? 'scan' : 'read'
}

/** A session title names its chapter: `[<book id> cNN] <mode>`. */
const CHAPTER_TITLE = /^\[(.+?) (c\d{2,3})\]/u

/** The catalog is re-read at most this often inside one conversation. */
const CATALOG_TTL_MS = 5000

/**
 * @param {unknown} value - the model's `pages` argument.
 * @param {number} [max] - how many pages this call may name.
 * @returns {number[]} valid pages, deduplicated, ascending, capped.
 */
export function normalizePages(value, max = MAX_PAGES) {
  return readPages(value, max)
}

/**
 * The page image file one PDF identity renders into.
 * @param {{ dataDir: string }} config - host config.
 * @param {string} key - PDF identity hash.
 * @param {number} page - 1-based page.
 * @param {number} [width] - image width; each width has its own cache folder.
 * @returns {string} absolute path.
 */
export function pageFile(config, key, page, width = PAGE_IMAGE_WIDTH) {
  return join(config.dataDir, 'thumbs', key, String(width), `p${String(page).padStart(4, '0')}.jpg`)
}

/**
 * Session → chapter resolution, shared by every reader tool.
 *
 * A reader conversation does not carry its chapter in a field: the workbench
 * writes a pending intent when it creates the session and renames the session
 * `[<book> cNN] <mode>` on its first turn. `pdf_page`, `pdf_text` and `pdf_find`
 * all resolve that the same way, so the mapping and its two caches live here
 * instead of once per tool.
 *
 * @param {{
 *   libraries: { active: () => Promise<object> },
 *   pending: { get: (id: string) => Promise<object | null> },
 *   titleOf: (sessionId: string) => Promise<string>,
 * }} deps - the stores a chapter is resolved from.
 * @returns {{ catalogFor: (library: object) => Promise<object>, chapterOf: (sessionId: string) => Promise<{ book: string, code: string } | null>, chapterCached: (sessionId: string) => Promise<{ book: string, code: string } | null>, chapterFile: (chapter: { book: string, code: string }) => Promise<object> }} the resolver.
 */
export function createChapterLocator(deps) {
  const { libraries, pending, titleOf } = deps
  let catalogCache = null
  let catalogAt = 0
  let catalogLibrary = ''
  // `when` runs once per model step: a positive answer is cached forever, a
  // negative one for a minute (the title of a brand-new session appears during
  // its first turn, so a permanent "no" would hide the tool from that session).
  const chapterCache = new Map()
  const NEGATIVE_TTL_MS = 60000

  /**
   * The catalog of the active library, reused for a few seconds.
   * @param {object} library - active library entry.
   * @returns {Promise<object>} the catalog.
   */
  async function catalogFor(library) {
    if (catalogCache !== null && catalogLibrary === library.id && Date.now() - catalogAt < CATALOG_TTL_MS) {
      return catalogCache
    }
    catalogCache = await loadCatalog({
      fragmentDir: library.fragmentDir,
      indexPath: library.indexPath,
      libraryDir: library.libraryDir,
      artifactDir: library.artifactDir,
      coverDir: library.coverDir,
    })
    catalogAt = Date.now()
    catalogLibrary = library.id
    return catalogCache
  }

  /**
   * Which chapter a session belongs to: the pending intent first, then the
   * title, which the workbench writes on the first turn.
   * @param {string} sessionId - the session.
   * @returns {Promise<{ book: string, code: string } | null>} the chapter.
   */
  async function chapterOf(sessionId) {
    if (typeof sessionId !== 'string' || sessionId === '') return null
    try {
      const entry = await pending.get(sessionId)
      if (entry !== null && entry !== undefined && typeof entry.bookId === 'string' && typeof entry.code === 'string') {
        return { book: entry.bookId, code: entry.code }
      }
    } catch {
      // A missing pending file just means this session was named already.
    }
    try {
      const title = await titleOf(sessionId)
      const match = CHAPTER_TITLE.exec(typeof title === 'string' ? title : '')
      if (match !== null) return { book: match[1], code: match[2].toLowerCase() }
    } catch {
      // No readable title: the session is not a reader conversation.
    }
    return null
  }

  /**
   * `chapterOf` with a tiny cache: the answer is stable once known.
   * @param {string} sessionId - the session.
   * @returns {Promise<{ book: string, code: string } | null>} the chapter.
   */
  async function chapterCached(sessionId) {
    const cached = chapterCache.get(sessionId)
    if (cached !== undefined) {
      if (cached.chapter !== null || Date.now() - cached.at < NEGATIVE_TTL_MS) return cached.chapter
    }
    const chapter = await chapterOf(sessionId)
    if (chapterCache.size > 500) chapterCache.clear()
    chapterCache.set(sessionId, { chapter, at: Date.now() })
    return chapter
  }

  /**
   * Drop the cached negative (or positive) answer for a session after the
   * pending intent changes. A note task is registered after `agent/created`
   * has already asked about it; without this the 60 s negative TTL hides
   * pdf_text et al from the first model step while the prompt tells it to
   * call them.
   * @param {string} sessionId - a session whose pending binding just changed.
   * @returns {void}
   */
  function forgetChapter(sessionId) {
    if (typeof sessionId === 'string' && sessionId !== '') chapterCache.delete(sessionId)
  }

  /**
   * The chapter's PDF file, in the active library.
   * @param {{ book: string, code: string }} chapter - the resolved chapter.
   * @returns {Promise<{ ok: true, library: object, book: object, chapter: object, path: string } | { ok: false, message: string }>} the file or why there is none.
   */
  async function chapterFile(chapter) {
    const library = await libraries.active()
    const match = resolveChapter(await catalogFor(library), chapter.book, chapter.code)
    if (match.ok !== true) {
      return { ok: false, message: `书库里找不到 ${chapter.book} ${chapter.code}：${match.message}` }
    }
    const source = chapterPdfPath(library, match.book, match.chapter)
    if (source.ok !== true) return { ok: false, message: '这一章的 PDF 文件不可用。' }
    return { ok: true, library, book: match.book, chapter: match.chapter, path: source.path }
  }

  return { catalogFor, chapterOf, chapterCached, chapterFile, forgetChapter }
}

/**
 * Resolve one PDF the model asked for by path, never outside the library.
 *
 * `pdf_page` is also the only way to look at a PDF the workbench just wrote
 * (a product awaiting a layout check), so a path is allowed — but the model is
 * answering with content from the user's disk, and a tool that opens any path
 * would read the whole machine. The library root is the fence: both sides go
 * through `realpath`, so `..`, a symlink or a junction cannot climb out.
 *
 * @param {string} libraryDir - the active library root.
 * @param {string} raw - what the model passed: relative to the library or absolute.
 * @returns {Promise<string>} the real path of an existing `.pdf` inside the library.
 */
export async function resolveLibraryPdf(libraryDir, raw) {
  const root = await realpath(libraryDir).catch(() => null)
  if (root === null) throw new Error('当前书库目录不可用，无法按路径打开 PDF。')
  const wanted = typeof raw === 'string' ? raw.trim() : ''
  if (wanted === '') throw new Error('path 是空的。')
  if (wanted.includes('\u0000')) throw new Error('path 不合法。')
  const absolute = isAbsolute(wanted) ? wanted : join(root, wanted)
  const real = await realpath(absolute).catch(() => null)
  if (real === null) throw new Error(`找不到这个 PDF：${wanted}`)
  const fence = root.endsWith(sep) ? root : root + sep
  if (real !== root && !real.startsWith(fence)) throw new Error('只能看当前书库目录里的 PDF。')
  const info = await stat(real).catch(() => null)
  if (info === null || !info.isFile()) throw new Error(`这不是一个文件：${wanted}`)
  if (!/\.pdf$/iu.test(real)) throw new Error(`这不是 PDF：${basename(real)}`)
  return real
}

/**
 * Build the tool from the services the plugin already owns.
 * @param {{
 *   config: { dataDir: string, toolsDir: string },
 *   libraries: { active: () => Promise<object> },
 *   pending: { get: (id: string) => Promise<object | null> },
 *   titleOf: (sessionId: string) => Promise<string>,
 *   attachments: () => object | undefined,
 *   runTool: (script: string, args: string[]) => Promise<void>,
 *   chapters?: ReturnType<typeof createChapterLocator>,
 * }} deps - injected services.
 * @returns {object} a ToolDefinition plus an `applies` predicate for registration.
 */
export function createPageTool(deps) {
  const { config, attachments, runTool } = deps
  const chapters = deps.chapters ?? createChapterLocator(deps)

  /**
   * Render the requested pages and publish them as image attachments.
   * @param {unknown} args - the model's arguments.
   * @param {{ agent?: { id: string } }} exec - the calling context.
   * @returns {Promise<object>} the result value rendered by `output.render`.
   */
  async function execute(args, exec) {
    const sessionId = exec !== null && exec !== undefined && exec.agent !== undefined ? exec.agent.id : ''
    const record = /** @type {Record<string, unknown>} */ (args !== null && typeof args === 'object' ? args : {})
    const wanted = typeof record.path === 'string' ? record.path.trim() : ''
    // A path asks for one PDF inside this library (a product awaiting a layout
    // check); no path keeps the old meaning: this session's chapter.
    let pdfPath = ''
    let bookLabel = ''
    let codeLabel = ''
    if (wanted !== '') {
      const library = await deps.libraries.active()
      const libraryDir = library !== null && typeof library === 'object' ? library.libraryDir : ''
      pdfPath = await resolveLibraryPdf(typeof libraryDir === 'string' ? libraryDir : '', wanted)
      bookLabel = basename(pdfPath).replace(/\.pdf$/iu, '')
    } else {
      const chapter = await chapters.chapterCached(sessionId)
      if (chapter === null) {
        throw new Error('这个会话没有关联到书库章节，pdf_page 不可用。')
      }
      const target = await chapters.chapterFile(chapter)
      if (target.ok !== true) throw new Error(target.message)
      pdfPath = target.path
      bookLabel = target.book.id
      codeLabel = target.chapter.code
    }
    const store = typeof attachments === 'function' ? attachments() : undefined
    if (store === undefined || store === null || typeof store.saveImages !== 'function') {
      throw new Error('宿主还没有准备好附件服务。')
    }
    const detail = normalizeDetail(record.detail)
    const width = detail === 'scan' ? SCAN_IMAGE_WIDTH : PAGE_IMAGE_WIDTH
    let pages = normalizePages(record.pages, detail === 'scan' ? MAX_SCAN_PAGES : MAX_PAGES)
    if (pages.length === 0) {
      const remembered = codeLabel === '' ? 0 : getReaderPage(bookLabel, codeLabel)
      pages = [remembered > 0 ? remembered : 1]
    }
    const info = await stat(pdfPath).catch(() => null)
    if (info === null || !info.isFile()) throw new Error('找不到这个 PDF 文件。')
    const key = createHash('sha1')
      .update(`${pdfPath}|${info.size}|${Math.floor(info.mtimeMs)}`)
      .digest('hex')
      .slice(0, 16)
    const script = join(config.toolsDir, 'pdf_thumbs.py')
    const first = pages[0]
    const last = pages[pages.length - 1]
    const missing = pages.filter(page => !existsSync(pageFile(config, key, page, width)))
    if (missing.length > 0) {
      // One range run when the pages are close, one run per page when the model
      // asks for 3 and 40: the script would otherwise render everything between.
      if (last - first + 1 <= pages.length + 2) {
        await runTool(script, [pdfPath, join(config.dataDir, 'thumbs', key), String(width), String(first), String(last)])
      } else {
        for (const page of pages) {
          if (existsSync(pageFile(config, key, page, width))) continue
          await runTool(script, [pdfPath, join(config.dataDir, 'thumbs', key), String(width), String(page), String(page)])
        }
      }
    }
    const files = []
    const shown = []
    const skipped = []
    const stem = codeLabel === '' ? bookLabel : `${bookLabel}-${codeLabel}`
    for (const page of pages) {
      const file = pageFile(config, key, page, width)
      const data = await readFile(file).catch(() => null)
      if (data === null || data.length === 0) {
        skipped.push(page)
        continue
      }
      files.push({ data, mediaType: 'image/jpeg', name: `${stem}-p${page}.jpg` })
      shown.push(page)
    }
    if (files.length === 0) {
      throw new Error(`这个 PDF 没有第 ${pages.join('、')} 页（或渲染失败）。`)
    }
    const images = await store.saveImages(files)
    return { book: bookLabel, code: codeLabel, detail, pages: shown, images, skipped }
  }

  return {
    name: PAGE_TOOL_NAME,
    description: '把当前这本书这一章的第 N 页渲染成图片给你看。看正文、公式、图表时用它；不要用 read 或 pwsh 打开 PDF 文件逐页读。不给页码就是读者此刻所在的那页。detail 选画质：不给或 "read" 是高清（1600px，一次最多 4 页），抄题干、看公式、核对原话用它；"scan" 是低清整页（720px，一次最多 8 页），只用来先找到某一节、某一组习题、某个图在第几页，看清标题和版式就够，别用它抄正文。',
    parameters: {
      type: 'object',
      properties: {
        // One schema for both qualities, so the cap is spelled out here rather
        // than guessed from the higher of the two.
        pages: {
          ...pagesSchema({ max: MAX_SCAN_PAGES, what: '看', unit: '页' }),
          description: `要看的页码（从 1 开始）：高清最多 ${String(MAX_PAGES)} 页、低清最多 ${String(MAX_SCAN_PAGES)} 页；写成数组 [12, 13]、字符串 "12,13"、"12-14" 或单个整数 12 都可以；省略表示读者此刻所在的那页。`,
        },
        detail: {
          type: 'string',
          enum: PAGE_DETAILS,
          description: 'read = 高清（默认，≤4 页）；scan = 低清定位（≤8 页）。',
        },
        path: {
          type: 'string',
          description: '要看另一份 PDF 时给它的路径（相对书库根，或书库目录里的绝对路径）——比如刚生成的习题解答 PDF，用来核对版式。只接受当前书库目录里的 .pdf；不给就是本章 PDF。',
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
          detail: { type: 'string' },
          pages: { type: 'array', items: { type: 'integer' } },
          images: { type: 'array', items: { type: 'object', additionalProperties: true } },
          skipped: { type: 'array', items: { type: 'integer' } },
        },
        required: ['book', 'code', 'detail', 'pages', 'images', 'skipped'],
        additionalProperties: false,
      },
      render: (args, value) => {
        const pages = Array.isArray(value.pages) ? value.pages : []
        const skipped = Array.isArray(value.skipped) ? value.skipped : []
        const quality = value.detail === 'scan' ? '（低清定位）' : ''
        const where = pages.length === 0 ? '没有可显示的页' : `第 ${pages.join('、')} 页`
        const missing = skipped.length === 0 ? '' : `；第 ${skipped.join('、')} 页不存在或渲染失败`
        /** @type {Array<{ type: 'text', text: string } | { type: 'image', attachment: unknown }>} */
        const blocks = [{ type: 'text', text: `${value.code === '' ? value.book : `${value.book} · ${value.code}`} · ${where}${quality}${missing}` }]
        for (const image of Array.isArray(value.images) ? value.images : []) {
          blocks.push({ type: 'image', attachment: image })
        }
        return blocks
      },
    },
    execute,
    /**
     * Whether this tool should be visible in one session. Reader conversations
     * are the ones with a chapter behind them.
     * @param {string} sessionId - the session.
     * @returns {Promise<boolean>} true for a chapter conversation.
     */
    applies: async sessionId => (await chapters.chapterCached(sessionId)) !== null,
  }
}
