/**
 * `article_pdf`: turn a long answer into a PDF in the chapter's products.
 *
 * The long-form tier asks for a self-contained short article, and the seed keeps
 * the chat down to three lines (hook / conclusion / file). Until now "file" had
 * no way to appear: the model could write Markdown, but nothing typeset it, so
 * the user had to copy the text out and export by hand.
 *
 * This tool is the missing half: the model hands over the article's Markdown and
 * a title, the Host typesets it with the same kernel the reader already uses
 * (Typst when installed, LaTeX otherwise) and writes `<库>/产物/<书>/<章>/<标题>.pdf`.
 * The Markdown source stays beside the PDF so the products list shows both.
 *
 * @module dsh-pdf-workbench/article-tool
 */
import { mkdir, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

import { chapterArtifactDir } from './artifacts.js'
import { createChapterLocator } from './page-tool.js'

/** The registered tool name. */
export const ARTICLE_TOOL_NAME = 'article_pdf'

/** Longer than this is not an article; refuse before a slow render. */
export const MAX_ARTICLE_CHARS = 200000

/** Longest accepted title. */
const MAX_TITLE = 80

/**
 * A file-name-safe title, Windows rules.
 * @param {unknown} value - proposed title.
 * @returns {string} the safe title (never empty).
 */
export function safeArticleTitle(value) {
  const text = typeof value === 'string' ? value.trim() : ''
  const cleaned = text.replace(/[<>:"/\\|?*\u0000-\u001f]/gu, '_').replace(/\s+/gu, ' ').trim()
  if (cleaned === '' || cleaned === '.' || cleaned === '..') return '长文'
  return cleaned.slice(0, MAX_TITLE)
}

/**
 * Build the tool from the services the plugin already owns.
 * @param {{
 *   config: { dataDir: string, toolsDir: string },
 *   libraries: { active: () => Promise<object> },
 *   pending: { get: (id: string) => Promise<object | null> },
 *   titleOf: (sessionId: string) => Promise<string>,
 *   renderMarkdown: (script: string, mdPath: string, outPath: string, env?: Record<string, string>) => Promise<string>,
 *   typeset: { engine: string, readingScript: string, env?: Record<string, string> },
 *   chapters?: ReturnType<typeof createChapterLocator>,
 * }} deps - injected services.
 * @returns {object} a ToolDefinition plus an `applies` predicate for registration.
 */
export function createArticleTool(deps) {
  const { config, renderMarkdown, typeset, titleOf } = deps
  const chapters = deps.chapters ?? createChapterLocator(deps)

  /**
   * Typeset the article and publish it in the chapter's products.
   * @param {unknown} args - the model's arguments.
   * @param {{ agent?: { id: string } }} exec - the calling context.
   * @returns {Promise<object>} the result value rendered by `output.render`.
   */
  async function execute(args, exec) {
    const sessionId = exec !== null && exec !== undefined && exec.agent !== undefined ? exec.agent.id : ''
    const chapter = await chapters.chapterCached(sessionId)
    if (chapter === null) {
      throw new Error('这个会话没有关联到书库章节，article_pdf 不可用。')
    }
    const target = await chapters.chapterFile(chapter)
    if (target.ok !== true) throw new Error(target.message)
    const markdown = args !== null && typeof args === 'object' && typeof args.markdown === 'string' ? args.markdown : ''
    const body = markdown.trim()
    if (body === '') throw new Error('article_pdf 需要 markdown：长文的正文。')
    if (body.length > MAX_ARTICLE_CHARS) {
      throw new Error(`长文太长（${body.length} 字符，上限 ${MAX_ARTICLE_CHARS}），请精简后只传正文。`)
    }
    const proposed = args !== null && typeof args === 'object' && typeof args.title === 'string' ? args.title.trim() : ''
    const title = proposed === ''
      ? safeArticleTitle(`${target.book.id} ${target.chapter.code} 长文`)
      : safeArticleTitle(proposed)
    const wanted = args !== null && typeof args === 'object' && typeof args.layout === 'string' ? args.layout.trim() : ''
    let layout = wanted === 'handout' ? 'handout' : 'article'
    if (wanted === '') {
      // 导读会话忘了带 layout 时不再悄悄退回读版式：会话标题里已经写着模式
      // （`[书名 cNN] 导读`），用它兜底。显式传的 layout 仍然优先。
      try {
        const sessionTitle = typeof titleOf === 'function' ? await titleOf(sessionId) : ''
        if (/导读|motivation note|guide/iu.test(String(sessionTitle ?? ''))) layout = 'handout'
      } catch {
        // 拿不到标题就按读版式：宁可版式普通，也不让 call 失败。
      }
    }
    const heading = args !== null && typeof args === 'object' && typeof args.heading === 'string'
      ? args.heading.trim()
      : ''
    if (typeset.available === false) {
      const reason = typeset.reason === 'typst-missing'
        ? '设置里选的是 Typst，但没有找到可用的 Typst（%LOCALAPPDATA%\\dsh-pdf-workbench\\typst 或 MATH_DESK_TYPST）'
        : typeset.reason === 'latex-missing'
          ? '设置里选的是 LaTeX，但没有找到 xelatex（TeX Live / MiKTeX）'
          : '没有可用的排版引擎：请安装 Typst 或 TeX Live，或在设置 → 环境 里改回自动'
      throw new Error(`排版引擎不可用：${reason}。正文没有丢失，可先保存 Markdown。`)
    }
    const dir = chapterArtifactDir({ artifactDir: target.library.artifactDir }, target.book.id, target.chapter.code)
    await mkdir(dir, { recursive: true })
    const mdPath = join(dir, `${title}.md`)
    const pdfPath = join(dir, `${title}.pdf`)
    await writeFile(mdPath, body.endsWith('\n') ? body : `${body}\n`, 'utf8')
    const env = { ...(typeset.env ?? {}) }
    if (layout === 'handout') {
      // 04 习题版式：题头两行由本章元数据拼出来，正文的 H1 由转换器丢掉。
      const line = `${target.book.id} · ${target.chapter.title}`
      env.MATH_DESK_LAYOUT = 'handout'
      env.MATH_DESK_HANDOUT_BOOKLINE = line
      env.MATH_DESK_HANDOUT_HEADLINE = line
      env.MATH_DESK_HANDOUT_TITLE = heading === '' ? title : heading
    } else if (/^#[ \t]/.test(body)) {
      // 读版：正文自带 `# 标题` 时，别再叠一个文件名标题（否则标题印两遍）。
      env.MATH_DESK_NO_TITLE = '1'
    }
    try {
      await renderMarkdown(typeset.readingScript, mdPath, pdfPath, env)
    } catch (error) {
      // The Markdown is the article: keep it, but do not leave a missing PDF
      // looking like a success.
      await rm(pdfPath, { force: true }).catch(() => {})
      throw new Error(`排版失败（${typeset.engine}）：${error !== null && error.message !== undefined ? error.message : String(error)}。正文已存为 ${mdPath}`)
    }
    return {
      book: target.book.id,
      code: target.chapter.code,
      title,
      name: `${title}.pdf`,
      path: pdfPath,
      engine: typeset.engine,
      chars: body.length,
    }
  }

  const engineLabel = typeset.engine === 'typst'
    ? `Typst${typeset.typstVersion === '' ? '' : ` ${typeset.typstVersion}`}（快）`
    : 'LaTeX（xelatex，质量优先）'
  const engineNote = typeset.available === false
    ? '当前设置的引擎不可用，调用会报错并提示安装。'
    : `当前排版引擎：${engineLabel}；由 设置 → 环境 的「PDF 排版引擎」决定（改后重启 DSH 生效）。`
  const layoutNote = '版式：`article`（默认，读版：居中标题 + 小节）或 `handout`（04 习题版式：题头「书名 · 第X章 章名」+「第X章 导读」+ 编号节 + 页眉页码）。导读用 `handout`，导读会话即使不传 layout 也按 handout 排。'
  return {
    name: ARTICLE_TOOL_NAME,
    description: `把长文正文（Markdown）排版成本章产物区里的 PDF；Markdown 图片 \`![图注](本地绝对路径)\` 会嵌进 PDF，所以带逻辑图的文章也走这一个工具。${engineNote}${layoutNote}长文档写完后调用一次；对话里只留「钩子 / 结论 / 文件」三行，不要贴全文。不要手写 tex 或反复生成预览图改版式。`,
    parameters: {
      type: 'object',
      properties: {
        markdown: {
          type: 'string',
          minLength: 1,
          description: '长文的完整正文（Markdown），含标题行与公式；不要包含“以下是全文”之类的前言。',
        },
        title: {
          type: 'string',
          maxLength: 120,
          description: '标题，用作产物文件名（例如「拉格朗日定理为什么重要」）。省略时用“书名 章号 长文”。',
        },
        layout: {
          type: 'string',
          enum: ['article', 'handout'],
          description: '版式：article = 读版（默认）；handout = 04 习题版式（题头 + 编号节 + 页眉页码），导读用它。',
        },
        heading: {
          type: 'string',
          maxLength: 60,
          description: 'handout 版式题头第二行，例如「第三章 导读」；省略时用标题。',
        },
      },
      required: ['markdown'],
      additionalProperties: false,
    },
    output: {
      schema: {
        type: 'object',
        properties: {
          book: { type: 'string' },
          code: { type: 'string' },
          title: { type: 'string' },
          name: { type: 'string' },
          path: { type: 'string' },
          engine: { type: 'string' },
          chars: { type: 'integer' },
        },
        required: ['book', 'code', 'title', 'name', 'path', 'engine', 'chars'],
        additionalProperties: false,
      },
      render: (args, value) => [{
        type: 'text',
        text: `长文已排版：${value.name}（${value.engine}，${value.chars} 字符）\n路径：${value.path}\n对话里只留三行（钩子 / 结论 / 文件）。`,
      }],
    },
    execute,
    /**
     * Whether this tool should be visible in one session.
     * @param {string} sessionId - the session.
     * @returns {Promise<boolean>} true for a chapter conversation.
     */
    applies: async sessionId => (await chapters.chapterCached(sessionId)) !== null,
  }
}
